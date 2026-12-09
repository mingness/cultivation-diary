/**
 * Photos in the read-only view are named for screen readers, and the editor never writes that name: the
 * sanitiser allows no `alt`, so a saved one would be dropped (and the entry's HTML would change).
 */
import { getSchema } from '@tiptap/core';
import type { DOMOutputSpec } from '@tiptap/pm/model';
import { describe, expect, it } from 'vitest';
import { contentExtensions } from '../src/screens/diary/schema.js';

function rendered(label?: string): Record<string, unknown> {
  const schema = getSchema(contentExtensions(label));
  const photo = schema.nodes.image!.create({ src: 'data:image/jpeg;base64,AAAA' });
  const spec = schema.nodes.image!.spec.toDOM!(photo) as DOMOutputSpec & [string, object];
  return spec[1] as Record<string, unknown>;
}

describe('photo label', () => {
  it('names each photo in the read-only view', () => {
    expect(rendered('Photo').alt).toBe('Photo');
  });

  it('leaves it out in the editor', () => {
    expect(rendered().alt ?? null).toBeNull();
  });
});
