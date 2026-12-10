from pathlib import Path
from time import monotonic, sleep
from unittest.mock import patch

from app.core.errors import ServiceError
from app.repositories.vector_repository import Target
from app.services.website_crawler import Response
from support import AppTestCase


ROOT = 'https://example.com/'


def fixture_fetch(url, allow):
    if not allow(url):
        raise ServiceError(422, 'Blocked by robots.txt')
    if url.endswith('/robots.txt'):
        return Response(url, 200, 'text/plain', None, b'User-agent: *\nDisallow: /private')
    if url.endswith('/sitemap.xml'):
        body = b'<urlset><url><loc>https://example.com/faq</loc></url></urlset>'
        return Response(url, 200, 'application/xml', None, body)
    if url == ROOT:
        body = b'''<html><head><title>Support Home</title></head><body><nav>Navigation boilerplate</nav>
        <main><h1>Returns</h1><p>Returns are accepted within 30 days.</p>
        <a href="/billing">Billing</a><a href="https://outside.example/help">External</a></main></body></html>'''
    else:
        name = url.rstrip('/').split('/')[-1].title()
        body = f'<html><title>{name}</title><main><h1>{name}</h1><p>Support information.</p></main></html>'.encode()
    return Response(url, 200, 'text/html', 'utf-8', body)


class WebsiteSourceTests(AppTestCase):
    @property
    def sources(self):
        return f'{self.base}/sources/websites'

    def enqueue(self, *websites):
        response = self.client.post(self.sources, json={'websites': websites})
        self.assertEqual(response.status_code, 202, response.text)
        return response.json()['source_ids']

    def wait_for_source(self, identifier):
        jobs = self.app.state.jobs_controller.ingestion
        for call in self.publish_ingestion.call_args_list:
            jobs.execute(self.org_id, call.args[2])
        deadline = monotonic() + 10
        while monotonic() < deadline:
            response = self.client.get(f'{self.sources}/{identifier}')
            self.assertEqual(response.status_code, 200, response.text)
            source = response.json()
            if source['status'] not in ('queued', 'crawling'):
                return source
            sleep(0.025)
        self.fail('Website crawl did not finish')

    def test_crawl_and_single_page_share_index_without_merging_documents(self):
        with patch('app.services.website_crawler.fetch', side_effect=fixture_fetch) as fetch:
            single_id, crawl_id = self.enqueue({'url': ROOT}, {'url': ROOT, 'mode': 'crawl', 'page_limit': 3})
            single = self.wait_for_source(single_id)
            crawl = self.wait_for_source(crawl_id)
        self.assertEqual((single['status'], single['page_count']), ('ready', 1))
        self.assertEqual((crawl['status'], crawl['page_count'], crawl['indexed_count']), ('ready', 3, 3))
        self.assertEqual({p['url'] for p in crawl['pages']}, {ROOT, f'{ROOT}billing', f'{ROOT}faq'})
        responses = self.client.get(f'{self.base}/documents').json()
        self.assertEqual(len(responses), 4)
        single_page = single['pages'][0]
        saved = Path(self.settings.data_dir) / 'uploads' / f"{single_page['id']}.md"
        self.assertIn('# Returns', saved.read_text())
        self.assertNotIn('Navigation boilerplate', saved.read_text())
        content_path = f"/pages/{single_page['id']}/content"
        preview = self.client.get(f'{self.sources}/{single_id}{content_path}')
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(preview.json(), {'markdown': saved.read_text()})
        self.assertEqual(self.client.get(f'{self.sources}/{crawl_id}{content_path}').status_code, 404)
        self.assertNotIn(
            'https://outside.example/help',
            {args.args[0] for args in fetch.call_args_list},
        )
        vectors = self.app.state.rag_controller.ingestion.vectors
        passage = vectors.passages(self.org_id, Target.draft(), single_page['id'])[0]
        self.assertEqual((passage['source_id'], passage['source_url'], passage['source_title']), (single_id, ROOT, 'Support Home'))

        self.assertEqual(self.client.delete(f"{self.sources}/{single_id}/pages/{single_page['id']}").status_code, 204)
        self.assertEqual(self.client.get(f'{self.sources}/{single_id}{content_path}').status_code, 404)
        self.assertFalse(saved.exists())
        self.assertEqual(vectors.passages(self.org_id, Target.draft(), single_page['id']), [])
        self.assertEqual(self.client.get(f'{self.sources}/{single_id}').json()['pages'][0]['status'], 'excluded')
        self.assertEqual(self.client.delete(f'{self.sources}/{crawl_id}').status_code, 204)
        self.assertEqual(self.client.get(f'{self.base}/documents').json(), [])

    def test_retry_reuses_saved_markdown_after_indexing_failure(self):
        ingestion = self.app.state.rag_controller.ingestion
        with patch('app.services.website_crawler.fetch', side_effect=fixture_fetch), patch.object(
            ingestion, 'index_website_page', side_effect=ServiceError(502, 'Indexing temporarily failed'),
        ):
            source_id, = self.enqueue({'url': ROOT})
            source = self.wait_for_source(source_id)
        self.assertEqual(source['status'], 'failed')
        self.assertTrue(ingestion.website_file(source['pages'][0]['id']).is_file())
        with patch('app.services.website_crawler.fetch') as fetch:
            self.assertEqual(self.client.post(f'{self.sources}/{source_id}/retry').status_code, 204)
            retried = self.wait_for_source(source_id)
            fetch.assert_not_called()
        self.assertEqual(retried['status'], 'ready')
        self.assertEqual(retried['pages'][0]['id'], source['pages'][0]['id'])

    def test_discovery_lists_urls_before_indexing_and_adds_only_selected_pages(self):
        jobs = self.app.state.jobs_controller.ingestion
        with patch('app.services.website_crawler.fetch', side_effect=fixture_fetch) as fetch:
            response = self.client.post(f'{self.sources}/discoveries', json={'url': ROOT, 'page_limit': 10})
            self.assertEqual(response.status_code, 202, response.text)
            discovery_id = response.json()['discovery_id']
            discovery_url = f'{self.sources}/discoveries/{discovery_id}'
            self.assertEqual(self.client.get(discovery_url).json()['status'], 'queued')
            jobs.execute(self.org_id, discovery_id)
            result = self.client.get(discovery_url).json()
            self.assertEqual(result['status'], 'completed')
            self.assertEqual(result['urls'], [ROOT, f'{ROOT}faq', f'{ROOT}billing'])
            self.assertEqual(self.client.get(f'{self.base}/documents').json(), [])
            self.assertEqual(self.client.get(self.sources).json(), [])
            self.assertFalse(self.provider.requests)
            self.assertNotIn(f'{ROOT}faq', [call.args[0] for call in fetch.call_args_list])
            self.assertEqual(self.client.get(f'{self.base}/jobs').json()[0]['kind'], 'discover_website')

            plan = {'url': ROOT, 'mode': 'selected', 'discovery_id': discovery_id}
            rejected = self.client.post(self.sources, json={
                'websites': [{**plan, 'selected_urls': [f'{ROOT}not-found-by-discovery']}],
            })
            self.assertEqual(rejected.status_code, 422, rejected.text)
            self.assertEqual(self.client.get(self.sources).json(), [])

            fetch.reset_mock()
            source_id, = self.enqueue({**plan, 'selected_urls': [f'{ROOT}billing']})
            source = self.wait_for_source(source_id)
            self.assertEqual(source['status'], 'ready')
            self.assertEqual([page['url'] for page in source['pages']], [f'{ROOT}billing'])
            self.assertEqual(len(self.client.get(f'{self.base}/documents').json()), 1)
            self.assertEqual([call.args[0] for call in fetch.call_args_list], [f'{ROOT}billing', f'{ROOT}robots.txt'])

            fetch.reset_mock()
            duplicate_id, = self.enqueue({**plan, 'selected_urls': [f'{ROOT}billing', f'{ROOT}faq']})
            self.assertEqual(duplicate_id, source_id)
            source = self.wait_for_source(source_id)
            self.assertEqual(source['indexed_count'], 2)
            self.assertEqual({page['url'] for page in source['pages']}, {f'{ROOT}billing', f'{ROOT}faq'})
            self.assertEqual([call.args[0] for call in fetch.call_args_list], [f'{ROOT}faq', f'{ROOT}robots.txt'])

    def test_discovery_follows_links_when_no_sitemap_is_available(self):
        def without_sitemap(url, allow):
            response = fixture_fetch(url, allow)
            if url == f'{ROOT}sitemap.xml':
                return Response(url, 404, 'text/plain', None, b'')
            if url == f'{ROOT}billing':
                return Response(url, 200, 'text/html', None, b'<a href="/details">Details</a>')
            return response

        with patch('app.services.website_crawler.fetch', side_effect=without_sitemap):
            response = self.client.post(f'{self.sources}/discoveries', json={'url': ROOT, 'page_limit': 3})
            discovery_id = response.json()['discovery_id']
            self.app.state.jobs_controller.ingestion.execute(self.org_id, discovery_id)
            result = self.client.get(f'{self.sources}/discoveries/{discovery_id}').json()
            self.assertEqual(result['urls'], [ROOT, f'{ROOT}billing', f'{ROOT}details'])
            self.assertEqual(result['status'], 'completed')
            self.assertFalse(self.provider.requests)

    def test_local_addresses_are_rejected_before_opening_a_connection(self):
        with patch('app.services.website_crawler.http.client.HTTPConnection') as connection:
            source_id, = self.enqueue({'url': 'http://127.0.0.1/'})
            source = self.wait_for_source(source_id)
            connection.assert_not_called()
        self.assertEqual(source['status'], 'failed')
        self.assertIn('Only public websites', source['pages'][0]['error'])
        preview = self.client.get(f"{self.sources}/{source_id}/pages/{source['pages'][0]['id']}/content")
        self.assertEqual(preview.json(), {'markdown': None})

    def test_crawl_reports_when_its_limit_leaves_pages_unvisited(self):
        with patch('app.services.website_crawler.fetch', side_effect=fixture_fetch):
            source_id, = self.enqueue({'url': ROOT, 'mode': 'crawl', 'page_limit': 1})
            source = self.wait_for_source(source_id)
        self.assertTrue(source['truncated'])
        self.assertEqual(source['indexed_count'], 1)
