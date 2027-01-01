import { Component, type ReactNode } from "react";
import { reportCrash } from "./crash-sender";

interface Crash {
  error: unknown;
  reset: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback: (crash: Crash) => ReactNode;
}

type ErrorBoundaryState = { crashed: false } | { crashed: true; error: unknown };

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { crashed: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { crashed: true, error };
  }

  override componentDidCatch(error: unknown): void {
    reportCrash(error);
  }

  private readonly reset = (): void => this.setState({ crashed: false });

  override render(): ReactNode {
    return this.state.crashed ? this.props.fallback({ error: this.state.error, reset: this.reset }) : this.props.children;
  }
}
