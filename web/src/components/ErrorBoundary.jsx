import { Component } from 'react';
import { reportClientError } from '../lib/api.js';

// Catches render errors in a page so one broken screen never blanks the whole app.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Page crashed:', error, info?.componentStack);
    reportClientError(error, { componentStack: String(info?.componentStack ?? '').slice(0, 2000) });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card mx-auto mt-10 max-w-lg text-center" role="alert">
        <h2 className="display mb-2 text-2xl">Something went wrong on this page.</h2>
        <p className="mb-5 text-sm text-soft">The rest of FlowSuite is still working. You can reload this page or go back to the dashboard.</p>
        <div className="flex justify-center gap-3">
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload page</button>
          <a className="btn" href="/">Go to dashboard</a>
        </div>
      </div>
    );
  }
}
