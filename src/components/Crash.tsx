import { Component, type ReactNode } from "react";
import { reportError } from "../lib/sentry";

// A screen that throws while drawing shows a plain sentence instead of a blank page. Part of a screen
// can name something else to show `instead`, such as nothing, and then the rest of it stays.
export class Crash extends Component<{ children: ReactNode; instead?: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error);
  }

  render() {
    const { children, instead } = this.props;
    if (!this.state.crashed) return children;
    if (instead !== undefined) return instead;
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
