import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

class MockResizeObserver implements ResizeObserver {
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    this.callback(
      [
        {
          target,
          contentRect: {
            width: 700,
            height: 600,
            top: 0,
            left: 0,
            bottom: 600,
            right: 700,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          },
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        },
      ],
      this
    );
  }

  unobserve(): void {}
  disconnect(): void {}
}

if (typeof window !== 'undefined') {
  window.ResizeObserver = MockResizeObserver;
}

if (typeof HTMLElement !== 'undefined') {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      if (this.getAttribute('data-testid') === 'timeline-scroll-container') {
        return 600;
      }
      return 0;
    },
  });

  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      if (this.getAttribute('data-testid') === 'timeline-scroll-container') {
        return 700;
      }
      return 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      if (this.hasAttribute('data-index')) {
        return 74;
      }
      return 0;
    },
  });
}

if (typeof Element !== 'undefined') {
  const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    if (this.getAttribute('data-testid') === 'timeline-scroll-container') {
      return {
        width: 700,
        height: 600,
        top: 0,
        left: 0,
        bottom: 600,
        right: 700,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    }
    if (this.hasAttribute('data-index')) {
      return {
        width: 680,
        height: 74,
        top: 0,
        left: 0,
        bottom: 74,
        right: 680,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    }
    return originalGetBoundingClientRect.call(this);
  };

  Element.prototype.scrollTo = function (
    optionsOrX?: ScrollToOptions | number,
    y?: number
  ) {
    const nextTop =
      typeof optionsOrX === 'object' && optionsOrX !== null
        ? (optionsOrX.top ?? 0)
        : (y ?? 0);
    Object.defineProperty(this, 'scrollTop', {
      configurable: true,
      writable: true,
      value: nextTop,
    });
    this.dispatchEvent(new Event('scroll'));
  };
}
