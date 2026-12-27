import { describe, expect, it } from 'vitest';
import { DEFAULT_LOGO, readLogoStyle, stampedName } from './photo-stamp';

describe('photo stamp settings', () => {
  it('falls back to the brand logo for missing or broken settings', () => {
    for (const raw of [null, undefined, '', '{bad', '[]', '"x"', 5]) expect(readLogoStyle(raw)).toEqual(DEFAULT_LOGO);
  });
  it('keeps valid choices and limits numbers so the logo can never become invisible', () => {
    expect(readLogoStyle('{"colour":"white","layout":"one","amount":2,"size":150,"strength":0}')).toEqual({ colour: 'white', layout: 'one', amount: 2, size: 150, strength: 15 });
    expect(readLogoStyle({ colour: 'pink', layout: 'x', amount: 99, size: -5, strength: null })).toEqual({ colour: 'brand', layout: 'all', amount: 9, size: 50, strength: 60 });
  });
  it('names stamped photos safely', () => {
    expect(stampedName('IMG 1.HEIC')).toBe('IMG 1.jpg');
    expect(stampedName('.png')).toBe('photo.jpg');
  });
});
