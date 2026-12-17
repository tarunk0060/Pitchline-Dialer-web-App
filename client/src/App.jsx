import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { UiProvider } from './components/ui';
import AppRoutes from './routes/AppRoutes';

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <UiProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </UiProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
