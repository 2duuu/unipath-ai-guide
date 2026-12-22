import { useState } from 'react';
import { ROUTES } from '@/lib/routes';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { autoSavePendingQuiz } from '@/lib/autoSavePendingQuiz';
import { hasPendingQuiz } from '@/lib/pendingQuiz';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useCopy } from '@/i18n';

export default function Signup() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const { toast } = useToast();
  const en = useCopy();
  const t = en.auth.signup;
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
    name: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    // Validate passwords match
    if (formData.password !== formData.confirmPassword) {
      setError(t.passwordsMismatch);
      setLoading(false);
      return;
    }

    // Validate password strength (must match backend rules)
    if (formData.password.length < 8) {
      setError(t.passwordTooShort);
      setLoading(false);
      return;
    }

    if (!/\d/.test(formData.password)) {
      setError(t.passwordNeedsNumber);
      setLoading(false);
      return;
    }

    try {
      const { confirmPassword, ...registerData } = formData;
      const userData = await register(registerData);
      
      // Check if there's a pending quiz to save
      if (hasPendingQuiz() && userData?.id) {
        const result = await autoSavePendingQuiz(userData.id);
        
        if (result.success) {
          toast({
            title: en.auth.quizSavedTitle,
            description: result.message,
          });
          navigate(ROUTES.account); // Redirect to account page
        } else if (result.error) {
          toast({
            title: en.common.warning,
            description: result.error,
            variant: 'destructive',
          });
          navigate(ROUTES.account); // Still redirect to account page
        } else {
          navigate('/'); // No pending quiz, go to home
        }
      } else {
        navigate('/'); // No pending quiz, go to home
      }
    } catch (err) {
      setError((err instanceof Error && err.message) || t.failed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold text-center">{t.title}</CardTitle>
          <CardDescription className="text-center">
            {t.subtitle}
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="name">{t.fullName}</Label>
              <Input
                id="name"
                name="name"
                type="text"
                placeholder={t.namePlaceholder}
                value={formData.name}
                onChange={handleChange}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="username">{t.username}</Label>
              <Input
                id="username"
                name="username"
                type="text"
                placeholder={t.usernamePlaceholder}
                value={formData.username}
                onChange={handleChange}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">{t.email}</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder={t.emailPlaceholder}
                value={formData.email}
                onChange={handleChange}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">{t.password}</Label>
              <Input
                id="password"
                name="password"
                type="password"
                placeholder="••••••••"
                value={formData.password}
                onChange={handleChange}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">{t.confirmPassword}</Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                placeholder="••••••••"
                value={formData.confirmPassword}
                onChange={handleChange}
                required
                disabled={loading}
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-4">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t.submitting}
                </>
              ) : (
                t.submit
              )}
            </Button>
            <p className="text-sm text-center text-muted-foreground">
              {t.haveAccount}{' '}
              <Link to="/login" className="text-primary hover:underline font-medium">
                {t.signIn}
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
