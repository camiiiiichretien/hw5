import { useState } from 'react';
import Auth from './components/Auth';
import Chat from './components/Chat';
import YouTubeChannelDownload from './components/YouTubeChannelDownload';
import './App.css';

function App() {
  const [activeTab, setActiveTab] = useState('chat');
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('chatapp_user');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.username === 'string'
        ? {
            username: parsed.username,
            first_name: parsed.first_name ?? '',
            last_name: parsed.last_name ?? '',
          }
        : null;
    } catch {
      return { username: raw, first_name: '', last_name: '' };
    }
  });

  const handleLogin = (userData) => {
    const u =
      typeof userData === 'string'
        ? { username: userData, first_name: '', last_name: '' }
        : { username: userData.username, first_name: userData.first_name ?? '', last_name: userData.last_name ?? '' };
    localStorage.setItem('chatapp_user', JSON.stringify(u));
    setUser(u);
  };

  const handleLogout = () => {
    localStorage.removeItem('chatapp_user');
    setUser(null);
  };

  if (user) {
    return (
      <div className="app-authenticated">
        <nav className="app-tabs">
          <button
            type="button"
            className={`app-tab${activeTab === 'chat' ? ' active' : ''}`}
            onClick={() => setActiveTab('chat')}
          >
            Chat
          </button>
          <button
            type="button"
            className={`app-tab${activeTab === 'youtube' ? ' active' : ''}`}
            onClick={() => setActiveTab('youtube')}
          >
            YouTube Channel Download
          </button>
        </nav>
        {activeTab === 'chat' && <Chat user={user} onLogout={handleLogout} />}
        {activeTab === 'youtube' && <YouTubeChannelDownload user={user} onLogout={handleLogout} />}
      </div>
    );
  }
  return <Auth onLogin={handleLogin} />;
}

export default App;
