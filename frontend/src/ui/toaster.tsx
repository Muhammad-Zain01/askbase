import {Toaster as Sonner} from 'sonner';

/** Small messages in the corner. Put <Toaster /> once in the app, then call toast('Saved') from ./toast. Colours follow the theme.
 * On a phone a message spans the screen, so taps go through it to the control underneath. Keep buttons out of messages. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      toastOptions={{
        className: 'max-sm:pointer-events-none',
        style: {
          background: 'var(--surface)',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--r-lg)',
          fontFamily: 'var(--f-body)',
          fontSize: '14px',
          boxShadow: 'var(--shadow-pop)',
        },
      }}
    />
  );
}
