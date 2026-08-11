import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './styles.css'

registerSW({ immediate: true })

// Pixi owns a WebGL context. React development StrictMode deliberately mounts
// effects twice, which tears that context down while its async initialization is
// still running and can leave Pixi's resize plugin half-initialized.
createRoot(document.getElementById('root')!).render(<App />)
