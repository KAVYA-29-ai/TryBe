import type { College } from './types';

export const COLLEGES: College[] = [
  {
    id: 'gla-university',
    name: 'GLA University',
    location: 'Mathura, Uttar Pradesh',
    city: 'Mathura',
    state: 'Uttar Pradesh',
    icon: 'account_balance',
    image:
      'https://lh3.googleusercontent.com/aida-public/AB6AXuBGxytKOaHObzqo9XfI7c2kw2SgDayFpE5scvrXJFd_ir6J0zUkbngQXVPmovaGG9ec-LPRFuCu3rwf_mff3HXDK4hkkSbBzJR29yR2h2uJkAMHKtpf3skUNU4HZSSdogHOQJm8WAYrB4b2XGVoH65K3_U5wpeOBOfzstEES9U4fOEy5PNZ-d0eZ7VEhQRxvOG0o7b14EeXRcgYPzyEYbHMdwfvVIaMImyncySiaSpJuUJS4XGcJL0x',
    students: '15k+',
    activeClubs: 45,
    isPrimary: true,
    about:
      'GLA University is a premier educational institution dedicated to fostering innovation, academic excellence, and holistic student development. Located in the cultural heart of Mathura, Uttar Pradesh, our sprawling campus provides a vibrant and modern ecosystem for learning and growth.',
    facilities: ['Advanced Tech Labs', 'Central Library', 'Sports Complex', 'Innovation Hub'],
  },
];

export function getCollegeById(id: string): College | undefined {
  return COLLEGES.find((c) => c.id === id);
}

export const PRIMARY_COLLEGE_ID = 'gla-university';
