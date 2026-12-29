import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Boxes, Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button } from '../../shared/components/ui/Button';
import { Input } from '../../shared/components/ui/Input';
import { clientEnv } from '../../shared/config/env';
import type { ApiErrorResponse } from '../../shared/types/api.types';
import { loginFormSchema, type LoginFormValues } from './auth.schema';
import { useAuth } from './useAuth';

export function LoginPage() {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldsEditable, setFieldsEditable] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      await login(values);
      void navigate('/', { replace: true });
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setServerError(err.response?.data.message ?? 'Unable to sign in. Please try again.');
      } else {
        setServerError('Unexpected error occurred while signing in.');
      }
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
            <Boxes className="h-6 w-6" />
          </div>
        </div>
        <h1 className="mt-4 text-center text-2xl font-bold tracking-tight text-slate-900">
          {clientEnv.VITE_APP_NAME}
        </h1>
        <p className="mt-1.5 text-center text-sm text-slate-500">
          Sign in to manage FIFO batches, valuation, and live events
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          {serverError && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 font-medium"
            >
              {serverError}
            </div>
          )}

          <form
            autoComplete="off"
            onSubmit={(e) => void handleSubmit(onSubmit)(e)}
            className="space-y-5"
          >
            <Input
              label="Username"
              type="text"
              autoComplete="off"
              readOnly={!fieldsEditable}
              onFocus={() => {
                setFieldsEditable(true);
              }}
              placeholder="Enter your username"
              leftIcon={<User className="h-4 w-4" />}
              error={errors.username?.message}
              {...register('username')}
            />

            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              readOnly={!fieldsEditable}
              onFocus={() => {
                setFieldsEditable(true);
              }}
              placeholder="Enter your password"
              leftIcon={<Lock className="h-4 w-4" />}
              error={errors.password?.message}
              rightAdornment={
                <button
                  type="button"
                  onClick={() => {
                    setShowPassword((prev) => !prev);
                  }}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
              {...register('password')}
            />

            <Button type="submit" isLoading={isSubmitting} className="w-full" size="lg">
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-indigo-500" />
            <span>Protected by JWT Authentication</span>
          </div>
        </div>
      </div>
    </main>
  );
}
