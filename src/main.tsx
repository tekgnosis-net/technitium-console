import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { loadConfig } from './lib/config'
// Fonts ship with the app: nothing is fetched from another site, so the console looks
// right when DNS is down and the content security policy can be "this origin only".
import '@fontsource-variable/geist'
import '@fontsource-variable/jetbrains-mono'
import './index.css'

// Runtime dials are read once, before the first render, so every component sees final values.
loadConfig().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
