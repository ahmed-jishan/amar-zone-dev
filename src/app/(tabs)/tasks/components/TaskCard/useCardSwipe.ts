'use client';
import { useRef, type PointerEvent, type MouseEvent } from 'react';
import { triggerHaptic } from '@/lib/native/haptics';

export type SwipeAction = 'complete' | 'tomorrow';
const COMMIT = 88;
const SLOP = 12;

/** Right completes, left moves to tomorrow. Buttons remain the primary path; mouse and keyboard never swipe. */
export function swipeAction(distance: number): SwipeAction | null {
  return distance >= COMMIT ? 'complete' : distance <= -COMMIT ? 'tomorrow' : null;
}

export function useCardSwipe(enabled: boolean, onAction: (action: SwipeAction) => void) {
  const gesture = useRef<{ id: number; x: number; y: number; distance: number; active: boolean; armed: SwipeAction | null } | null>(null);
  const swallowClick = useRef(false);

  const paint = (row: HTMLElement, distance: number, armed: SwipeAction | null) => {
    row.style.setProperty('--swipe', `${distance}px`);
    row.dataset.swipe = distance > 0 ? 'complete' : distance < 0 ? 'tomorrow' : '';
    row.toggleAttribute('data-swipe-armed', armed !== null);
  };
  const finish = (event: PointerEvent<HTMLElement>, commit: boolean) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    event.currentTarget.removeAttribute('data-swiping');
    paint(event.currentTarget, 0, null);
    if (current.active && commit && current.armed) onAction(current.armed);
  };
  if (!enabled) return {};
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      swallowClick.current = false;
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, active: false, armed: null };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const current = gesture.current;
      if (!current || current.id !== event.pointerId) return;
      const dx = event.clientX - current.x, dy = event.clientY - current.y;
      if (!current.active) {
        if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) { gesture.current = null; return; }
        if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        current.active = true;
        swallowClick.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.setAttribute('data-swiping', '');
      }
      current.distance = Math.max(-132, Math.min(132, dx));
      const armed = swipeAction(current.distance);
      if (armed && armed !== current.armed) void triggerHaptic('light');
      current.armed = armed;
      paint(event.currentTarget, current.distance, armed);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => finish(event, true),
    // The browser claimed the touch for vertical scrolling, or the system interrupted it.
    onPointerCancel: (event: PointerEvent<HTMLElement>) => finish(event, false),
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
