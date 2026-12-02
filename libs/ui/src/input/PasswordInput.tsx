import { useState } from 'react';

import { Eye, EyeOff, Lock } from 'lucide-react';

import { Button } from '../button/Button';

import { Input } from './Input';
import type { PasswordInputProps } from './Input.types';

export type { PasswordInputProps };

export function PasswordInput({
  leftIcon = Lock,
  showToggle = true,
  ...props
}: PasswordInputProps) {
  const [show, setShow] = useState(false);

  return (
    <Input
      {...props}
      type={show ? 'text' : 'password'}
      leftIcon={leftIcon}
      rightAction={
        showToggle ? (
          <Button
            variant="ghost"
            icon={show ? EyeOff : Eye}
            disabled={props.disabled}
            onClick={() => setShow(prev => !prev)}
            aria-label={show ? 'Hide password' : 'Show password'}
            className="h-6! w-6! min-h-6 min-w-6 shrink-0"
          />
        ) : undefined
      }
    />
  );
}
