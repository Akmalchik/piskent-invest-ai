'use client';

import { useEffect, useState } from 'react';
import { readSiteLanguage, type SiteLanguage } from './siteCopy';

export function usePublicLanguage() {
  const [language, setLanguage] = useState<SiteLanguage>('uz');
  useEffect(() => {
    const sync = () => setLanguage(readSiteLanguage(window.location.search));
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    return () => { document.documentElement.lang = 'uz'; };
  }, [language]);

  function selectLanguage(next: SiteLanguage) {
    const address = new URL(window.location.href);
    address.searchParams.set('lang', next);
    window.history.replaceState(window.history.state, '', address);
    setLanguage(next);
  }
  return [language, selectLanguage] as const;
}
