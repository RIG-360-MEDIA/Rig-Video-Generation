"use client";

import { Component, type ReactNode, type ErrorInfo } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Top-level React error boundary.
 * Catches unhandled render errors in any child tree and renders a
 * recovery UI instead of a blank white screen.
 * Must be a class component — React error boundaries cannot be function components.
 */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[NewsForge] Unhandled render error:", error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "40vh",
            gap: "20px",
            padding: "32px",
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "50%",
              backgroundColor: "#450a0a",
              border: "1px solid #dc2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "22px",
              fontWeight: 700,
              color: "#dc2626",
              flexShrink: 0,
            }}
          >
            !
          </div>
          <div>
            <p
              style={{
                fontSize: "18px",
                fontWeight: 600,
                color: "#f8fafc",
                marginBottom: "8px",
              }}
            >
              Something went wrong
            </p>
            <p
              style={{
                fontSize: "14px",
                color: "#a1a1aa",
                maxWidth: "420px",
                lineHeight: "1.6",
              }}
            >
              {this.state.error?.message ??
                "An unexpected error occurred. Please try again or reload the page."}
            </p>
          </div>
          <button
            onClick={this.handleReset}
            style={{
              backgroundColor: "#dc2626",
              color: "#ffffff",
              border: "none",
              borderRadius: "8px",
              padding: "10px 28px",
              fontSize: "14px",
              fontWeight: 600,
              cursor: "pointer",
              transition: "background-color 0.15s",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "#b91c1c";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "#dc2626";
            }}
          >
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
