import { initTheme } from './kit';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import WopSyncAdminButton from './WopSyncAdminButton';
import './index.css';

class GlobalErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: any }> {
  props: { children: React.ReactNode };
  state: { hasError: boolean; error: any };
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("Global Catch:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '40px', fontFamily: 'sans-serif', textAlign: 'center', background: '#f8fafc', minHeight: '100vh' }}>
          <h1 style={{ color: '#e11d48' }}>Algo deu errado</h1>
          <p style={{ color: '#64748b' }}>Ocorreu um erro ao iniciar o aplicativo.</p>
          <div style={{ textAlign: 'left', background: '#fff', padding: '20px', borderRadius: '10px', marginTop: '20px', border: '1px solid #e2e8f0', overflow: 'auto' }}>
            <pre style={{ margin: 0, fontSize: '12px' }}>{this.state.error?.stack || String(this.state.error)}</pre>
          </div>
          <button 
            onClick={() => window.location.reload()}
            style={{ marginTop: '20px', padding: '10px 20px', background: '#f97316', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}
          >
            Tentar Recarregar
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

const container = document.getElementById('root');
if (container) {
  initTheme();
  const root = createRoot(container);
  root.render(
    <GlobalErrorBoundary>
      <App />
      <WopSyncAdminButton />
    </GlobalErrorBoundary>
  );
}
