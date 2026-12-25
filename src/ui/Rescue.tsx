import { Component, type ReactNode } from 'react';
import { SOURCE } from '../version.ts';

/**
 * What is left when the interface breaks: words and a way out, instead of a black page.
 * It also happens after a release, when an old tab asks for a file that is gone.
 */
export class Rescue extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="rescue">
        <div role="alert">
          <h1>Lost contact with the star</h1>
          <p>Something broke on this page. Reloading it is usually enough.</p>
        </div>
        <div className="exits">
          <button type="button" className="quiet" onClick={() => window.location.reload()}>
            Reload the page
          </button>
          {/* Without the address of the star, in case it is the one that breaks the page. */}
          <a href={window.location.pathname}>Go to the home page</a>
          {SOURCE && <a href={`${SOURCE}/issues`}>Report the problem</a>}
        </div>
      </main>
    );
  }
}
