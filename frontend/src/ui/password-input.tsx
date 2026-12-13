import {Eye, EyeOff} from 'lucide-react';
import {useState} from 'react';
import {Button} from './button';
import {Input, type InputProps} from './input';

export function PasswordInput(props: Omit<InputProps, 'type' | 'trailing'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Input {...props} type={visible ? 'text' : 'password'} trailing={
      <Button variant="ghost" size="icon-sm" className="-mr-1.5 size-6" aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => setVisible(!visible)}>
        <Icon aria-hidden />
      </Button>
    } />
  );
}
