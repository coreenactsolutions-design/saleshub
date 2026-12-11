import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
  resetKey?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="card empty" role="alert">
          <div className="flex justify-center mb-2">
            <AlertTriangle size={24} style={{ color: 'var(--danger)' }} />
          </div>
          <div className="serif text-[22px]">Something went wrong rendering this screen</div>
          <div className="text-[13px] muted mt-1 max-w-md mx-auto">
            {this.state.error.message || 'An unexpected UI error occurred.'}
          </div>
          <div className="flex justify-center gap-2 mt-4">
            <button
              className="btn btn-primary btn-sm"
              onClick={() => this.setState({ error: null })}
            >
              <RefreshCw size={13} /> Try again
            </button>
            <a href="/" className="btn btn-sm">
              Back to dashboard
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
