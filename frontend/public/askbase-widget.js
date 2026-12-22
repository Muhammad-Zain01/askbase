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
      :host { --askbase-spacing: 16px; --askbase-gap: min(var(--askbase-spacing), max(16px, 5vw));
        position: fixed; right: var(--askbase-gap); bottom: var(--askbase-gap); z-index: 2147483000; }
      button { padding: 0; display: grid; place-items: center; margin-left: auto; border: 1px solid #18181b;
        border-radius: 6px; width: 40px; height: 40px; background: #18181b; color: white; cursor: pointer;
        box-shadow: inset 0 1px 0 #ffffff1f, 0 1px 2px #18181b40; }
      button:hover { filter: brightness(1.12); }
      button:active { background: #18181b; }
      @media (prefers-reduced-motion: no-preference) {
        button { transition: filter .12s, box-shadow .12s; }
        button:active { transform: scale(.97); }
      }
      button svg { width: 18px; height: 18px; }
      button:focus-visible { outline: 2px solid #3b6ae080; outline-offset: 2px; }
      iframe { display: block; width: min(390px, calc(100vw - 2 * var(--askbase-gap)));
        height: min(560px, calc(100dvh - 60px - var(--askbase-gap)));
        margin-bottom: 8px; border: 1px solid #ececee; border-radius: 6px;
        background: white; box-shadow: 0 8px 24px #10122026; }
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
    // Only local constants, checked #rrggbb colors and bounded sizes reach styles, even for a malformed response.
    const colors = {indigo: '#4f46e5', blue: '#1d4ed8', teal: '#0f766e', plum: '#7e22ce', ink: '#18181b'};
    const paths = {
      chat: 'M21 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 3V11.5A7.5 7.5 0 0 1 10.5 4h3a7.5 7.5 0 0 1 7.5 7.5Z',
      support: 'M3 14v-2a9 9 0 0 1 18 0v6q0 3-3 3h-5M3 12h4v6H5q-2 0-2-2Z M21 12h-4v6h4',
      help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3h.01',
    };
    // Match features/visitor/chat-theme.ts: white on a dark color, black on a light one.
    const foreground = (hex) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const part = parseInt(hex.slice(at, at + 2), 16) / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? '#ffffff' : '#000000';
    };
    let closedIcon = paths.chat;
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
      path.setAttribute('d', expanded ? 'm18 6-12 12M6 6l12 12' : closedIcon);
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
    // Never block opening or load a chat session for a closed button. Sites with a restrictive
    // connect-src keep the default launcher and still load the configured chat inside the frame.
    fetch(`${origin}/api/v1/public/widgets/${assistant}/launcher`, {credentials: 'omit', referrerPolicy: 'no-referrer'})
      .then(response => response.ok ? response.json() : {})
      .then(({color, icon, shape, side, spacing, button_radius: buttonRadius, panel_radius: panelRadius}) => {
        const size = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
        const fill = Object.hasOwn(colors, color) ? colors[color] : /^#[0-9a-f]{6}$/.test(color) ? color : null;
        if (fill) {
          button.style.backgroundColor = fill;
          button.style.borderColor = fill;
          button.style.color = foreground(fill);
        }
        if (side === 'left') {
          host.style.left = 'var(--askbase-gap)';
          host.style.right = 'auto';
          button.style.marginLeft = '0';
        }
        // On a narrow screen the gap stays small, so the chat keeps its width.
        if (size(spacing, 64)) host.style.setProperty('--askbase-spacing', `${spacing}px`);
        if (size(panelRadius, 32)) frame.style.borderRadius = `${panelRadius}px`;
        if (shape === 'circle') button.style.borderRadius = '50%';
        else if (size(buttonRadius, 20)) button.style.borderRadius = `${buttonRadius}px`;
        if (Object.hasOwn(paths, icon)) closedIcon = paths[icon];
        renderButton();
      })
      .catch(() => { /* The unstyled button stays usable. */ });
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, {once: true});
})();
