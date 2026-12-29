import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/manrope';
import { IconContext } from '@phosphor-icons/react/dist/lib/context';
import App from './App.jsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <IconContext.Provider value={{ size: 24, weight: 'bold' }}><App /></IconContext.Provider>,
);
