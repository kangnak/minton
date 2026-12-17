import { Navigate, Route, Routes } from 'react-router-dom';
import AuthGate from './components/AuthGate';
import Layout from './components/Layout';
import ConferenceDetail from './pages/ConferenceDetail';
import Conferences from './pages/Conferences';
import Leaderboard from './pages/Leaderboard';
import Members from './pages/Members';
import Players from './pages/Players';
import { useAuth } from './lib/auth';

function AdminOnly({ children }: { children: JSX.Element }) {
  const { isAdmin, isLoading } = useAuth();
  if (isLoading) return null;
  return isAdmin ? children : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <AuthGate>
      <Layout>
        <Routes>
          <Route path="/" element={<Conferences />} />
          <Route path="/conferences/:id" element={<ConferenceDetail />} />
          <Route path="/players" element={<Players />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route
            path="/access"
            element={
              <AdminOnly>
                <Members />
              </AdminOnly>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </AuthGate>
  );
}
