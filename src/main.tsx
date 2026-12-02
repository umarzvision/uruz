import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import './styles/app.css';

registerSW({ immediate: true });

// Старые версии кэшировали ответы Supabase (с контактами) в Service Worker — удаляем этот кэш.
if (typeof caches !== 'undefined') {
  caches.delete('supabase-api-cache').catch(() => undefined);
}

render(<App />, document.getElementById('app')!);
