import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { UserProfile } from '../types/aurix';
import './admin.css';
import { ConsoleApp } from './ConsoleApp';

export function mountConsole(
  container: HTMLElement,
  props: {
    onExit: () => void;
    user: UserProfile | null;
    panelPath: string;
  }
): () => void {
  const root: Root = createRoot(container);
  root.render(
    <React.StrictMode>
      <ConsoleApp onExit={props.onExit} user={props.user} panelPath={props.panelPath} />
    </React.StrictMode>
  );
  return () => {
    root.unmount();
  };
}
