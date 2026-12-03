import { describe, expect, it } from 'vitest';
import { refineApiUrl } from './refineApi';

describe('refineApiUrl', () => {
  it('uses /api on this origin when the build names no API', () => {
    expect(refineApiUrl(undefined, '/')).toBe('/api');
    expect(refineApiUrl(undefined, '/afterglow/')).toBe('/afterglow/api');
  });

  it('has no API when the build sets it empty', () => {
    expect(refineApiUrl('', '/')).toBeNull();
    expect(refineApiUrl('  ', '/')).toBeNull();
  });

  it('uses an API deployed elsewhere, without a trailing slash', () => {
    expect(refineApiUrl('https://api.example.com', '/')).toBe('https://api.example.com');
    expect(refineApiUrl('https://api.example.com/', '/')).toBe('https://api.example.com');
  });
});
