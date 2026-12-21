import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../lib/api';
import toast from 'react-hot-toast';
import { disconnectSocket } from '../lib/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('hfa_token');
    const params = new URLSearchParams(window.location.search);
    const impersonateCode = params.get('impersonate_code');

    if (impersonateCode) {
      setLoading(true);
      api.post('/api/auth/impersonate/exchange', { code: impersonateCode })
        .then(data => {
          localStorage.setItem('hfa_token', data.token);
          setUser(data.user);
          setProfile(data.user);
          toast.success(`Impersonation active: Viewing as ${data.user?.full_name || 'Client'}`);
          // Navigate to dashboard — this MUST happen or the new tab stays on /login
          window.location.href = '/dashboard';
        })
        .catch(err => {
          toast.error(err.message || 'Failed to exchange impersonation code.');
          window.history.replaceState({}, document.title, window.location.pathname);
        })
        .finally(() => setLoading(false));
    } else if (token) {
      api.get('/api/auth/profile')
        .then(data => { 
          const userRole = data.user?.role || 'client';
          if (userRole !== 'client' && !data.user?.is_impersonation) {
            localStorage.removeItem('hfa_token');
            setUser(null);
            setProfile(null);
          } else {
            setUser(data.user); 
            setProfile(data.user); // In MongoDB, user and profile are the same document
          }
        })
        .catch(() => { localStorage.removeItem('hfa_token'); })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password, recaptchaToken) => {
    let clientTimezone = '';
    let clientIp = '';
    let clientCity = '';
    let clientCountry = '';
    let clientLocation = '';

    try {
      clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {}

    // Fast browser-side location resolution via ipinfo.io (1.2s timeout so login is never blocked)
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1200);
      const res = await fetch('https://ipinfo.io/json', { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) {
        const info = await res.json();
        clientIp = info.ip || '';
        clientCity = info.city || '';
        clientCountry = info.country || '';
        if (info.city && info.country) {
          clientLocation = `${info.city}, ${info.country}`;
        }
      }
    } catch {}

    const data = await api.post('/api/auth/login', { 
      email, 
      password,
      recaptchaToken,
      client_timezone: clientTimezone,
      client_ip: clientIp,
      client_city: clientCity,
      client_country: clientCountry,
      client_location: clientLocation,
      client_platform: 'web',
      client_mode: 'web',
      client_app_name: 'Client Portal',
    });
    const userRole = data.user?.role || 'client';
    if (userRole !== 'client' && !data.user?.is_impersonation) {
      throw new Error('Staff and administrator accounts cannot log in here. Please use the HFA Admin Portal.');
    }
    localStorage.setItem('hfa_token', data.token); // Changed from data.session.access_token
    setUser(data.user);
    setProfile(data.user); // Merged in MongoDB
    return data;
  };

  const logout = async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {}
    localStorage.removeItem('hfa_token');
    sessionStorage.removeItem('dismissed_site_prompt');
    setUser(null);
    setProfile(null);
    disconnectSocket();
  };

  const endImpersonation = async () => {
    try {
      await api.post('/api/auth/impersonate/end');
    } catch (e) {}
    localStorage.removeItem('hfa_token');
    setUser(null);
    setProfile(null);
    toast.success('Impersonation session ended.');
    setTimeout(() => {
      window.location.href = '/login';
      try {
        window.close();
      } catch (e) {}
    }, 1000);
  };

  const updateProfile = (newProfile) => {
    setProfile(newProfile);
    setUser(newProfile);
  };

  const refreshUser = async () => {
    try {
      const data = await api.get('/api/auth/profile');
      if (data?.user) {
        setUser(data.user);
        setProfile(data.user);
        return data.user;
      }
    } catch (_) {}
    return null;
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, login, logout, endImpersonation, updateProfile, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
