'use client';
import { useUiText } from '../lib/lang';

/** Apart from the button, so that a server page can still use a button as a link. */
export const BusyText = () => <span className="sr-only">{useUiText().busy}</span>;
