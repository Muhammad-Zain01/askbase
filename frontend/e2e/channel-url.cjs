// The address of an organization's first channel of a kind. Channels are rows with ids, so scripts look the id up.
module.exports = async function channelUrl(request, org, kind) {
  const channels = await (await request.get(org + '/channels')).json();
  return org + '/channels/' + channels.find(item => item.kind === kind).id;
};
