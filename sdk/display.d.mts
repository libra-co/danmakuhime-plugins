export function receiptLabel(status: string): string;
export function clockText(until: number, left?: number): string;
export function buttonCaption(block: {
  label: string;
  indicator?: string;
  until?: number;
  remaining?: number;
}): string;
export function privateText(block: {
  text?: string;
  receipt?: boolean;
}): string | undefined;
