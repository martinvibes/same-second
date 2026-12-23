import { Component, type ReactNode } from "react";
import { reportError } from "../lib/sentry";

// A screen that throws while drawing shows a plain sentence instead of a blank page.
export class Crash extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error);
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main className="page">
        <h1 tabIndex={-1} ref={(heading) => heading?.focus()}>This screen stopped working.</h1>
        <p>
          <button type="button" className="button" onClick={() => location.reload()}>Reload</button>
        </p>
      </main>
    );
  }
}
