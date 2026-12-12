import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { loadConfig } from './lib/config'
import './index.css'

// Runtime dials are read once, before the first render, so every component sees final values.
loadConfig().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
