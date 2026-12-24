import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { hasFailed, RemoteImage } from '@/shared/ui/remote-image';

describe('hasFailed', () => {
  it('detects an image that failed before React attached onError', () => {
    expect(hasFailed({ complete: true, naturalWidth: 0 })).toBe(true);
  });

  it('leaves loading and loaded images alone', () => {
    expect(hasFailed({ complete: false, naturalWidth: 0 })).toBe(false);
    expect(hasFailed({ complete: true, naturalWidth: 64 })).toBe(false);
  });
});

describe('RemoteImage', () => {
  const render = (src: string | null) =>
    renderToStaticMarkup(
      <RemoteImage src={src} alt="Miniatura" className="size-16" fallback={<i>marcador</i>} />,
    );

  it('renders the image, or the fallback when there is no URL', () => {
    expect(render('https://example.com/t.jpg')).toMatch(
      /<img[^>]*src="https:\/\/example.com\/t.jpg"/,
    );
    expect(render('https://example.com/t.jpg')).not.toContain('marcador');
    expect(render(null)).toBe('<i>marcador</i>');
  });
});
