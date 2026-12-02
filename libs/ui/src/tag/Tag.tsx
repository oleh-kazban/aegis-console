import { type ElementType, isValidElement, type MouseEvent } from 'react';

import { X } from 'lucide-react';

import { Button } from '../button/Button';
import { useUiMessages } from '../messages';
import { TONE_SHAPE_CLASSES, toneClasses } from '../tone/tone.utils';

import { type TagIcon, type TagProps, type TagShape } from './Tag.types';
import { SEMANTIC_COLOR_MAP } from './tag.utils';

function renderTagIcon(icon: TagIcon | undefined) {
  if (!icon) return null;

  if (isValidElement(icon)) {
    return icon;
  }

  const IconComponent = icon as ElementType;
  return <IconComponent className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
}

const REMOVE_BUTTON_SHAPE_CLASSES: Record<TagShape, string> = {
  rounded: 'rounded-sm!',
  pill: 'rounded-full!',
};

/* --------------------------------------------------------------------------
   TAG COMPONENT
   -------------------------------------------------------------------------- */

export function Tag({
  ref,
  id,
  role,
  title,
  'aria-label': ariaLabel,
  variant = 'subtle',
  color = 'default',
  shape = 'rounded',
  leftIcon,
  rightIcon,
  onRemove,
  removeAriaLabel: removeAriaLabelProp,
  uppercase = false,
  mono = false,
  disabled = false,
  className = '',
  children,
}: TagProps) {
  const messages = useUiMessages();
  const colorClass = toneClasses(SEMANTIC_COLOR_MAP[color], variant);

  const handleRemove = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!disabled && onRemove) {
      onRemove(e);
    }
  };

  const computedRemoveAriaLabel =
    removeAriaLabelProp ||
    (typeof children === 'string'
      ? messages.tag.removeNamed({ name: children })
      : messages.tag.remove);

  return (
    <span
      ref={ref}
      id={id}
      role={role}
      title={title}
      aria-label={ariaLabel}
      className={`inline-flex items-center w-fit border font-semibold select-none transition-colors h-6 text-xs px-2.5 gap-1.5 leading-none ${
        TONE_SHAPE_CLASSES[shape]
      } ${colorClass} ${uppercase ? 'uppercase tracking-wider' : ''} ${
        mono ? 'font-mono' : ''
      } ${disabled ? 'opacity-50' : ''} ${className}`.trim()}
    >
      {/* Left Icon */}
      {renderTagIcon(leftIcon)}

      {/* Content */}
      {children && <span className="truncate">{children}</span>}

      {/* Right Icon */}
      {renderTagIcon(rightIcon)}

      {/* Dismiss / Remove Button */}
      {onRemove && (
        <Button
          variant="ghost"
          icon={X}
          disabled={disabled}
          onClick={handleRemove}
          aria-label={computedRemoveAriaLabel}
          className={`${REMOVE_BUTTON_SHAPE_CLASSES[shape]} ${
            shape === 'pill' ? '-mr-1' : '-mr-1.5'
          } h-5! w-5! after:absolute after:-inset-0.5 text-inherit! opacity-60 hover:opacity-100 hover:bg-current/10!`}
        />
      )}
    </span>
  );
}
