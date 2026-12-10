import {RouterProvider} from 'react-router/dom';
import {TooltipProvider} from '@/ui/tooltip';
import {Toaster} from '@/ui/toaster';
import {router} from './router';

export function App() {
  return (
    <TooltipProvider>
      <RouterProvider router={router} />
      <Toaster />
    </TooltipProvider>
  );
}
