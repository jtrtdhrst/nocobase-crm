import type { HTMLAttributes, ReactElement } from 'react';

export function LegalAiFirstLogo(
  props: HTMLAttributes<HTMLSpanElement>,
): ReactElement {
  return (
    <span {...props} className={['font-semibold tracking-tight', props.className].filter(Boolean).join(' ')}>
      Legal <span className='text-primary'>AI</span> First
    </span>
  );
}
