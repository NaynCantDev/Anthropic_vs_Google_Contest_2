import { Component, type ErrorInfo, type ReactNode } from 'react';
import { STORAGE_KEY } from '../persistence/storage';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected rendering error.',
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('EventTrace Studio ErrorBoundary caught:', error, info);
  }

  private handleResetAndReload = (): void => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors during recovery.
    }
    window.location.reload();
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: 'var(--bg-canvas)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          style={{
            maxWidth: '520px',
            width: '100%',
            padding: '24px',
            borderRadius: '12px',
            border: '1px solid var(--status-error-border)',
            background: 'var(--bg-surface)',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: '18px' }}>
            EventTrace Studio encountered an error
          </h1>
          <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={this.handleResetAndReload}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              background: 'var(--accent-primary)',
              color: '#ffffff',
              fontWeight: 600,
            }}
          >
            Reset Workspace &amp; Reload
          </button>
        </div>
      </div>
    );
  }
}
