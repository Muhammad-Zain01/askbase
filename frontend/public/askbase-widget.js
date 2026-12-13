(() => {
  const script = document.currentScript;
  const assistant = script?.dataset.assistant;
  if (!assistant || !/^[a-zA-Z0-9_-]{1,64}$/.test(assistant) || !script.src) return;
  const origin = new URL(script.src).origin;
  const mount = () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({mode: 'open'});
    const style = document.createElement('style');
    style.textContent = `
      :host { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; }
      button { display: grid; place-items: center; margin-left: auto; border: 0; border-radius: 50%;
        width: 48px; height: 48px; background: #6941e8; box-shadow: 0 4px 14px #4424a940; color: white; cursor: pointer; }
      button:hover { background: #5834d4; }
      @media (prefers-reduced-motion: no-preference) {
        button { transition: transform .14s, background-color .14s; }
        button:active { transform: scale(.93); }
      }
      button svg { width: 22px; height: 22px; }
      button:focus-visible { outline: 3px solid #a899ff; outline-offset: 3px; }
      iframe { display: block; width: min(390px, calc(100vw - 32px)); height: min(560px, calc(100dvh - 86px));
        margin-bottom: 10px; border: 1px solid #e3e4ec; border-radius: 14px;
        background: white; box-shadow: 0 12px 44px #1a27463d; }
      iframe[hidden] { display: none; }
    `;
    const frame = document.createElement('iframe');
    frame.title = 'AskBase chat';
    frame.id = 'askbase-chat-panel';
    frame.hidden = true;
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-controls', frame.id);
    const renderButton = () => {
      const expanded = !frame.hidden;
      const label = expanded ? 'Close chat' : 'Open chat';
      button.setAttribute('aria-expanded', String(expanded));
      button.setAttribute('aria-label', label);
      button.title = label;
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke', 'currentColor');
      icon.setAttribute('stroke-width', '2');
      icon.setAttribute('stroke-linecap', 'round');
      icon.setAttribute('stroke-linejoin', 'round');
      icon.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(icon.namespaceURI, 'path');
      path.setAttribute('d', expanded ? 'm18 6-12 12M6 6l12 12' : 'M21 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 3V11.5A7.5 7.5 0 0 1 10.5 4h3a7.5 7.5 0 0 1 7.5 7.5Z');
      icon.append(path);
      button.replaceChildren(icon);
    };
    const reportVisibility = () => {
      frame.contentWindow?.postMessage({type: 'askbase:widget-visibility', opened: !frame.hidden}, origin);
    };
    window.addEventListener('message', (event) => {
      if (event.origin === origin && event.source === frame.contentWindow && event.data === 'askbase:widget-ready') {
        reportVisibility();
      }
    });
    const toggle = () => {
      frame.hidden = !frame.hidden;
      if (!frame.hidden && !frame.hasAttribute('src')) frame.src = `${origin}/a/${assistant}?embed=1`;
      reportVisibility();
      renderButton();
    };
    renderButton();
    button.addEventListener('click', toggle);
    shadow.append(style, frame, button);
    document.body.append(host);
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, {once: true});
})();
