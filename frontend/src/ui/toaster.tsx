import {Toaster as Sonner} from 'sonner';

/** Small messages in the corner. Put <Toaster /> once in the app, then call toast('Saved') from ./toast. Colours follow the theme. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      toastOptions={{
        style: {
          background: 'var(--surface)',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--r-md)',
          fontFamily: 'var(--f-body)',
          fontSize: '13px',
          boxShadow: 'var(--shadow-pop)',
        },
      }}
    />
  );
}
