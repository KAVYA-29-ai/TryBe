import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { authService } from '../services/authService';

export default function Signup() {
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password || password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setError('');
    setIsSubmitting(true);
    try {
      const baseUsername =
        email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || 'student';
      const username = `${baseUsername}_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
      const { session } = await authService.signUp({
        email: email.trim(),
        password,
        username,
        displayName: name.trim(),
      });

      if (session) {
        navigate('/onboarding');
      } else {
        setError(
          'Your account was created, but Supabase did not start a session. Disable email confirmation in Supabase Auth settings for immediate access.'
        );
      }
    } catch (signupError) {
      setError(signupError instanceof Error ? signupError.message : 'Unable to create your account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-background text-on-background font-body-md min-h-screen flex items-center justify-center relative overflow-hidden py-xl">
      {/* Atmospheric Background */}
      <div 
        className="absolute inset-0 z-0 opacity-30 bg-cover bg-center mix-blend-screen" 
        style={{ backgroundImage: "url('https://lh3.googleusercontent.com/aida-public/AB6AXuDNISUjRUPQeJlZt4x2GQa9ZXj4-cTyVcgwKDCRo3Dw_AcE0poSG52jG94PpcIOv0Ez4S8J2kR6gjAhDLw37rHgkz-BNh6JY8gwQJRQVkK54lqYWKA1PhfcJTWnWD0rYJylCUX5GaX2m0lZJupr1gQfRrpF8Wj6tKZrol2F2yyx0M3onm3Q5bwSQa6CrJ7NFrOPXcN55IBUaw9iElqGwutTr4qLNo2ut2dG0lhGeRvNVD4nZwH4WjDH')" }}
      ></div>
      
      {/* Radial Glow */}
      <div className="absolute inset-0 z-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-primary-container/10 via-background to-background pointer-events-none"></div>
      
      {/* Main Signup Card Container */}
      <main className="relative z-10 w-full max-w-[440px] px-margin-mobile md:px-0">
        <motion.div 
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', bounce: 0, duration: 0.5 }}
          className="bg-surface/70 backdrop-blur-2xl saturate-150 border border-outline-variant/50 rounded-xl p-xl shadow-[0_8px_32px_rgba(0,0,0,0.4)] relative overflow-hidden"
        >
          {/* Close button */}
          <Link 
            to="/" 
            className="absolute top-4 right-4 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-full w-8 h-8 flex items-center justify-center transition-all z-20"
            aria-label="Close and go back to home"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </Link>

          {/* Top accent line */}
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-background via-primary-container to-background"></div>
          
          {/* Brand Header */}
          <header className="flex flex-col items-center mb-xl">
            <div className="mb-lg w-32 h-auto flex items-center justify-center">
              <img src="https://lh3.googleusercontent.com/aida-public/AB6AXuAPwO8jubVyMkgNylR2FO332JvpR1c-mAQIBwvs2-7jgxVQSLtA-by6oVysApIwAjY690ocToDBoy7bxHzPXu9cO7fpA1hHhd04VFgh-kQQHKf5W95a16vKVx6bmovGgTYmZebqDDUI7yiDcsN2nFUj7dlUgMuqjudx5yU1QRk6s2oHmKe75T1qL_6bEGyEb4zLN7_pWfxgu5suquoP5HHJQIaUjRieYsIhnOT-BAqx5U7sqABPekYc652GRi9kU3Kptg" alt="TRYBE Logo" className="w-full h-auto object-contain" />
            </div>
            <h2 className="font-headline-md text-headline-md text-on-surface mb-base text-center">Create an account</h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant text-center">Join your campus network and find your people.</p>
          </header>

          {error && (
            <div className="mb-md p-sm bg-error-container/40 border border-error/50 rounded-lg text-on-error-container font-body-sm flex items-center gap-xs">
              <span className="material-symbols-outlined text-[18px]">error</span>
              <span>{error}</span>
            </div>
          )}
          {/* Signup Form */}
          <form onSubmit={handleSignup} className="flex flex-col gap-md">
            <div>
              <label className="block font-label-sm text-label-sm text-on-surface mb-xs" htmlFor="name">Full Name</label>
              <input 
                className="w-full h-12 bg-surface-container-low border border-outline-variant rounded-lg px-md font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container transition-all placeholder:text-on-surface-variant/50" 
                id="name" 
                name="name" 
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Alex Morgan" 
                required 
                type="text" 
              />
            </div>

            <div>
              <label className="block font-label-sm text-label-sm text-on-surface mb-xs" htmlFor="email">Email address</label>
              <input 
                className="w-full h-12 bg-surface-container-low border border-outline-variant rounded-lg px-md font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container transition-all placeholder:text-on-surface-variant/50" 
                id="email" 
                name="email" 
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="name@university.edu" 
                required 
                type="email" 
              />
            </div>

            <div>
              <label className="block font-label-sm text-label-sm text-on-surface mb-xs" htmlFor="password">Password</label>
              <div className="relative">
                <input 
                  className="w-full h-12 bg-surface-container-low border border-outline-variant rounded-lg pl-md pr-12 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container transition-all placeholder:text-on-surface-variant/50" 
                  id="password" 
                  name="password" 
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••" 
                  required 
                  type={showPassword ? "text" : "password"} 
                />
                <button 
                  className="absolute right-0 top-0 h-full px-sm flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors focus:outline-none" 
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                    {showPassword ? "visibility" : "visibility_off"}
                  </span>
                </button>
              </div>
            </div>

            <div>
              <label className="block font-label-sm text-label-sm text-on-surface mb-xs" htmlFor="confirmPassword">Confirm Password</label>
              <div className="relative">
                <input 
                  className="w-full h-12 bg-surface-container-low border border-outline-variant rounded-lg pl-md pr-12 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container transition-all placeholder:text-on-surface-variant/50" 
                  id="confirmPassword" 
                  name="confirmPassword" 
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="••••••••" 
                  required 
                  type={showConfirmPassword ? "text" : "password"} 
                />
                <button 
                  className="absolute right-0 top-0 h-full px-sm flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors focus:outline-none" 
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                    {showConfirmPassword ? "visibility" : "visibility_off"}
                  </span>
                </button>
              </div>
            </div>

            <motion.button 
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
              className="w-full h-12 mt-xs bg-secondary-container hover:bg-[#9b3141] text-on-secondary-container font-label-md text-label-md rounded-lg transition-colors flex items-center justify-center gap-2 relative group overflow-hidden border border-transparent hover:border-on-secondary-container/20 cursor-pointer" 
              type="submit"
              disabled={isSubmitting}
            >
              <span className="relative z-10">{isSubmitting ? 'Creating account...' : 'Sign Up'}</span>
            </motion.button>
          </form>

          <footer className="mt-xl text-center">
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Already have an account? 
              <Link to="/login" className="text-primary hover:text-primary-fixed transition-colors font-medium underline underline-offset-4 decoration-primary/30 hover:decoration-primary ml-1">Log in</Link>
            </p>
          </footer>
        </motion.div>
      </main>
    </div>
  );
}
