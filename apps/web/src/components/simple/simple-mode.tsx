'use client';

import { createContext, useContext } from 'react';

const SimpleModeContext = createContext(false);

/** Marks everything below it as the simple invoicing app served from /simple. */
export function SimpleModeProvider({ children }: { children: React.ReactNode }) {
  return <SimpleModeContext.Provider value>{children}</SimpleModeContext.Provider>;
}

/** False everywhere in the full app, so shared forms keep all of their fields there. */
export function useSimpleMode() {
  return useContext(SimpleModeContext);
}

/** UAE standard VAT rate, preselected on new documents for a VAT-registered business. */
export const UAE_STANDARD_VAT_RATE = 5;
