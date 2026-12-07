import { useState } from 'react';

import { Eye, EyeOff, Lock } from 'lucide-react';

import { Button } from '../button/Button';
import { useUiMessages } from '../messages';

import { Input } from './Input';
import type { PasswordInputProps } from './Input.types';

export type { PasswordInputProps };

export function PasswordInput({ leftIcon = Lock, ...props }: PasswordInputProps) {
  const messages = useUiMessages();
  const [show, setShow] = useState(false);

  return (
    <Input
      {...props}
      type={show ? 'text' : 'password'}
      leftIcon={leftIcon}
      rightAction={
        <Button
          variant="ghost"
          icon={show ? EyeOff : Eye}
          disabled={props.disabled}
          onClick={() => setShow(prev => !prev)}
          aria-label={show ? messages.passwordInput.hide : messages.passwordInput.show}
          className="h-6! w-6! min-h-6 min-w-6 shrink-0"
        />
      }
    />
  );
}
