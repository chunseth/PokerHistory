import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Home from './Home.jsx';
import Room from './Room.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/r/:roomId" element={<Room />} />
    </Routes>
  </BrowserRouter>,
);
