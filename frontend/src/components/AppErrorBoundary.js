import React from 'react';

// Red de seguridad: si una pantalla falla al dibujarse, en vez de dejar toda la app en
// blanco (ni «atrás» la recupera) se muestra un aviso con «Volver a intentar».
export class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
    this.reset = this.reset.bind(this);
    this.onNavigate = this.onNavigate.bind(this);
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('Pantalla con error', error, info?.componentStack);
  }

  componentDidMount() { window.addEventListener('popstate', this.onNavigate); }

  componentWillUnmount() { window.removeEventListener('popstate', this.onNavigate); }

  onNavigate() { if (this.state.failed) this.setState({ failed: false }); }

  reset() { this.setState({ failed: false }); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#F8F6F0', fontFamily: 'system-ui, sans-serif' }} data-testid="app-error-boundary">
        <div style={{ maxWidth: 420, background: '#fff', border: '1px solid #E8E5DE', borderRadius: 16, padding: 24, textAlign: 'center' }}>
          <p style={{ fontSize: 20, fontWeight: 700, color: '#101D36', margin: 0 }}>Algo falló en esta pantalla</p>
          <p style={{ fontSize: 15, color: '#475569', marginTop: 8 }}>Lo que ya guardaste no se perdió. Toca «Volver a intentar»; si sigue igual, recarga la página.</p>
          <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={this.reset} style={{ minHeight: 48, padding: '0 20px', borderRadius: 12, border: 0, background: '#101D36', color: '#fff', fontSize: 15, fontWeight: 600 }}>Volver a intentar</button>
            <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 20px', borderRadius: 12, border: '1px solid #D9D4C7', background: '#fff', color: '#101D36', fontSize: 15, fontWeight: 600 }}>Recargar</button>
          </div>
        </div>
      </div>
    );
  }
}
