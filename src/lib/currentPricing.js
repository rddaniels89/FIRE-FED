import { getPriceBook } from './pricing';

/** The prices this build shows. Vite replaces the variable when it builds. */
export const PRO_PRICING = getPriceBook(import.meta.env.VITE_PRO_PRICING);
