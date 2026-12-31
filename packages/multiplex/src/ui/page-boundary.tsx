import type { ErrorInfo, ReactNode } from "react";
import { Component } from "react";

import type { Labels } from "../labels.js";

/** Keeps a page that throws inside its own pane. */
export class PageBoundary extends Component<
  { labels: Labels; onRetry?: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("A page in a pane stopped rendering.", error, info);
  }

  render() {
    const { labels, onRetry, children } = this.props;

    if (!this.state.failed) return children;

    return (
      <div role="alert" className="mx-failed">
        <b>{labels.paneFailed}</b>
        <p>{labels.paneFailedBody}</p>
        <button
          type="button"
          onClick={() => {
            onRetry?.();
            this.setState({ failed: false });
          }}
        >
          {labels.tryAgain}
        </button>
      </div>
    );
  }
}
