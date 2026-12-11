import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { CheckCircle, Plus, X } from 'lucide-react';
import { sendContactUsEmail } from '@/services/emailService';
import { InlineError } from '@/components/common/InlineError';
import { ContactNavigation } from '@/components/features/landing/ContactNavigation';
import { Footer } from '@/components/features/landing/Footer';
import { DebugGrid } from '@/components/common/DebugGrid';

const ContactUs = () => {
  const navigate = useNavigate();
  const [openFaqQuestions, setOpenFaqQuestions] = useState<Set<string>>(new Set());

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    message: ''
  });
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    message: ''
  });

  // Handle hash navigation (e.g., /contact-us#faq)
  useEffect(() => {
    const hash = window.location.hash;
    if (hash) {
      // Small delay to ensure DOM is fully rendered
      setTimeout(() => {
        const element = document.querySelector(hash);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    }
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setSubmitError(null);
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    if (errors[name as keyof typeof errors]) {
      setErrors(prev => ({
        ...prev,
        [name]: ''
      }));
    }
  };

  const validateForm = () => {
    const newErrors = {
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      message: ''
    };

    let isValid = true;

    if (!formData.firstName.trim()) {
      newErrors.firstName = 'Please enter your first name';
      isValid = false;
    }

    if (!formData.lastName.trim()) {
      newErrors.lastName = 'Please enter your last name';
      isValid = false;
    }

    if (!formData.email.trim()) {
      newErrors.email = 'Please enter your email address';
      isValid = false;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email address';
      isValid = false;
    }

    if (!formData.phone.trim()) {
      newErrors.phone = 'Please enter your phone number';
      isValid = false;
    }

    if (!formData.message.trim()) {
      newErrors.message = 'Please enter a message';
      isValid = false;
    }

    setErrors(newErrors);
    return isValid;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      console.log('Sending contact form...');

      const result = await sendContactUsEmail({
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        message: formData.message,
      });

      console.log('Email result:', result);

      if (result.success) {
        setIsSubmitted(true);
        setIsSubmitting(false);
      } else {
        console.error('Email failed:', result.error);
        setSubmitError(result.error || 'Failed to send message. Please try again.');
        setIsSubmitting(false);
      }
    } catch (error) {
      console.error('Error submitting form:', error);
      setSubmitError('An unexpected error occurred. Please try again.');
      setIsSubmitting(false);
    }
  };

  const handleCloseSuccessModal = () => {
    setIsSubmitted(false);
    setFormData({
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      message: ''
    });
  };

  const faqs = [
  {
    question: 'How do I get started?',
    answer: "Request a demo. We'll show you how Qwohter works, then send you an invitation to set up your account."
  },
  {
    question: 'What does Qwohter cost?',
    answer: 'We offer a single, simple plan: $20 per user per month. No tiers and no usage limits, just one predictable rate. Billing updates automatically as you add or remove active users.'
  },
  {
    question: 'How do I add new users to my account?',
    answer: 'Organization owners and admins can invite team members from Settings → Team. Click "Invite Member," enter their email, and assign a role (Admin or Member). Invited users receive an email to join and billing adjusts automatically for active users.'
  },
  {
    question: 'How do I create a quote?',
    answer: "Upload the manufacturer's quote as a PDF, scan, Excel, Word or SIF file. Qwohter reads the lines and checks them against the quote's own totals. Then tell it your markup, labor and freight in plain words, and apply the price when it looks right."
  },
  {
    question: 'Can the AI get a price wrong?',
    answer: "The AI never calculates a price. It reads the manufacturer's lines, and code does all the math. Anything that doesn't match the manufacturer's totals is flagged, and no price changes until you apply it."
  },
  {
    question: 'How does quote tracking work?',
    answer: 'Each proposal is a draft, submitted, won or rejected. Every price you apply is saved as a version, so you can see what changed. A won proposal becomes a project on your board.'
  },
  {
    question: 'Can I analyze quote performance?',
    answer: 'Yes. Qwohter includes built-in analytics that help you understand how your team performs over time. Track total quotes sent, win rate, revenue, and other key metrics. Use insights to identify what’s working and improve your quoting process.'
  },
  {
    question: 'How do customers accept a proposal?',
    answer: 'They get a link by email, review the proposal and sign it online.'
  },
  {
    question: 'Will proposals look like ours?',
    answer: "Yes. Upload proposals you've already sent, and Qwohter follows their wording, terms and closing text. You can change any section by saying what you want."
  },
  {
    question: 'Is my data secure?',
    answer: 'Yes. Data is encrypted in transit and at rest using industry-standard protections. We run on secure cloud infrastructure with backups, support multi-factor authentication, and follow common compliance practices to keep your quotes and client data safe.'
  },
  {
    question: 'Can I cancel my subscription anytime?',
    answer: 'Yes. Cancel anytime from Account Settings. There are no long-term contracts or cancellation fees. You’ll retain access until the end of your current billing period and can export all your data before losing access.'
  },
  {
    question: 'What kind of support do you offer?',
    answer: 'We provide email support for all users with typical response times under 24 hours. Our Help Center includes guides, tutorials, and best practices to help you get the most from Qwohter.'
  },
  {
    question: 'What makes Qwohter different from other platforms?',
    answer: "Quotes usually live in spreadsheets while projects are managed from email and other tools. Qwohter keeps quoting and project management together, through to billing, so everyone sees the same numbers."
  }
];


  const toggleFaq = (question: string) => {
    setOpenFaqQuestions(prev => {
      const newSet = new Set(prev);
      if (newSet.has(question)) {
        newSet.delete(question);
      } else {
        newSet.add(question);
      }
      return newSet;
    });
  };

  return (
    <div className="min-h-screen bg-[#FFFEFA] overflow-x-hidden">
      <DebugGrid />

      {/* Navigation Bar */}
      <ContactNavigation activeSection="contact" />

      {/* Hero Section with Background */}
      <section className="relative w-full overflow-hidden">
        <img
          src="/images/landing/contact-hero-bg.svg"
          alt="Contact Hero Background"
          className="absolute inset-0 w-full h-full object-cover"
        />

        {/* Content Container with max-width constraint */}
        <div className="relative h-full max-w-[1120px] mx-auto px-5 sm:px-8 flex flex-col lg:flex-row items-start justify-between pt-28 sm:pt-32 lg:pt-40 pb-16 lg:pb-24 gap-12 lg:gap-16">
          {/* Left Content Container */}
          <div className="z-10 w-full min-w-0 lg:flex-1">
        <h2 className="text-fluid-3xl text-balance bg-[linear-gradient(180deg,#2A2828_0%,#777777_100%)] [-webkit-background-clip:text] bg-clip-text [-webkit-text-fill-color:transparent] [text-fill-color:transparent] mb-[20px]" style={{ fontFamily: 'Urbanist, sans-serif', fontWeight: 600, letterSpacing: '0.02em' }}>
          Connect With Our Team<br />Request a Demo
        </h2>
        <p className="text-fluid-base text-pretty text-[#343432] max-w-[500px] mb-[30px]" style={{ fontFamily: 'Urbanist, sans-serif', fontWeight: 400 }}>
          Have questions or need help? We're here to assist you. Reach out and let's start a conversation.
        </p>

        {/* Feature Boxes */}
        <div className="flex flex-col gap-4">
          {/* Box 1 */}
          <div className="w-full max-w-[484px] min-h-[44px] rounded-lg bg-white/60 border border-white flex items-center px-4 sm:px-6 py-2 gap-4">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
              <path d="M24 12C24 13.024 22.742 13.868 22.49 14.812C22.23 15.788 22.888 17.148 22.394 18.002C21.892 18.87 20.382 18.974 19.678 19.678C18.974 20.382 18.87 21.892 18.002 22.394C17.148 22.888 15.788 22.23 14.812 22.49C13.868 22.742 13.024 24 12 24C10.976 24 10.132 22.742 9.188 22.49C8.212 22.23 6.852 22.888 5.998 22.394C5.13 21.892 5.026 20.382 4.322 19.678C3.618 18.974 2.108 18.87 1.606 18.002C1.112 17.148 1.77 15.788 1.51 14.812C1.258 13.868 0 13.024 0 12C0 10.976 1.258 10.132 1.51 9.188C1.77 8.212 1.112 6.852 1.606 5.998C2.108 5.13 3.618 5.026 4.322 4.322C5.026 3.618 5.13 2.108 5.998 1.606C6.852 1.112 8.212 1.77 9.188 1.51C10.132 1.258 10.976 0 12 0C13.024 0 13.868 1.258 14.812 1.51C15.788 1.77 17.148 1.112 18.002 1.606C18.87 2.108 18.974 3.618 19.678 4.322C20.382 5.026 21.892 5.13 22.394 5.998C22.888 6.852 22.23 8.212 22.49 9.188C22.742 10.132 24 10.976 24 12Z" fill="#EE6C4D"/>
              <path d="M15.4679 8.42393L10.8999 12.9919L8.5319 10.6259C8.28494 10.3791 7.95007 10.2404 7.6009 10.2404C7.25174 10.2404 6.91687 10.3791 6.6699 10.6259C6.42308 10.8729 6.28442 11.2078 6.28442 11.5569C6.28442 11.9061 6.42308 12.241 6.6699 12.4879L9.9919 15.8099C10.2323 16.05 10.5581 16.1849 10.8979 16.1849C11.2377 16.1849 11.5635 16.05 11.8039 15.8099L17.3279 10.2859C17.5747 10.039 17.7134 9.70409 17.7134 9.35493C17.7134 9.00576 17.5747 8.67089 17.3279 8.42393C17.2058 8.30172 17.0608 8.20478 16.9013 8.13864C16.7417 8.0725 16.5706 8.03845 16.3979 8.03845C16.2252 8.03845 16.0541 8.0725 15.8945 8.13864C15.735 8.20478 15.59 8.30172 15.4679 8.42393Z" fill="#FFFCEE"/>
            </svg>
            <div>
              <p className="text-base text-[#343432]" style={{ fontFamily: 'Urbanist, sans-serif', fontWeight: 400 }}>
                Finish quotes <span className="font-semibold text-[#EE6C4D]">in minutes</span>
              </p>
            </div>
          </div>

          {/* Box 2 */}
          <div className="w-full max-w-[484px] min-h-[44px] rounded-lg bg-white/60 border border-white flex items-center px-4 sm:px-6 py-2 gap-4">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
              <path d="M24 12C24 13.024 22.742 13.868 22.49 14.812C22.23 15.788 22.888 17.148 22.394 18.002C21.892 18.87 20.382 18.974 19.678 19.678C18.974 20.382 18.87 21.892 18.002 22.394C17.148 22.888 15.788 22.23 14.812 22.49C13.868 22.742 13.024 24 12 24C10.976 24 10.132 22.742 9.188 22.49C8.212 22.23 6.852 22.888 5.998 22.394C5.13 21.892 5.026 20.382 4.322 19.678C3.618 18.974 2.108 18.87 1.606 18.002C1.112 17.148 1.77 15.788 1.51 14.812C1.258 13.868 0 13.024 0 12C0 10.976 1.258 10.132 1.51 9.188C1.77 8.212 1.112 6.852 1.606 5.998C2.108 5.13 3.618 5.026 4.322 4.322C5.026 3.618 5.13 2.108 5.998 1.606C6.852 1.112 8.212 1.77 9.188 1.51C10.132 1.258 10.976 0 12 0C13.024 0 13.868 1.258 14.812 1.51C15.788 1.77 17.148 1.112 18.002 1.606C18.87 2.108 18.974 3.618 19.678 4.322C20.382 5.026 21.892 5.13 22.394 5.998C22.888 6.852 22.23 8.212 22.49 9.188C22.742 10.132 24 10.976 24 12Z" fill="#EE6C4D"/>
              <path d="M15.4679 8.42393L10.8999 12.9919L8.5319 10.6259C8.28494 10.3791 7.95007 10.2404 7.6009 10.2404C7.25174 10.2404 6.91687 10.3791 6.6699 10.6259C6.42308 10.8729 6.28442 11.2078 6.28442 11.5569C6.28442 11.9061 6.42308 12.241 6.6699 12.4879L9.9919 15.8099C10.2323 16.05 10.5581 16.1849 10.8979 16.1849C11.2377 16.1849 11.5635 16.05 11.8039 15.8099L17.3279 10.2859C17.5747 10.039 17.7134 9.70409 17.7134 9.35493C17.7134 9.00576 17.5747 8.67089 17.3279 8.42393C17.2058 8.30172 17.0608 8.20478 16.9013 8.13864C16.7417 8.0725 16.5706 8.03845 16.3979 8.03845C16.2252 8.03845 16.0541 8.0725 15.8945 8.13864C15.735 8.20478 15.59 8.30172 15.4679 8.42393Z" fill="#FFFCEE"/>
            </svg>
            <div>
              <p className="text-base text-[#343432]" style={{ fontFamily: 'Urbanist, sans-serif', fontWeight: 400 }}>
                Manage every project <span className="font-semibold text-[#EE6C4D]">in one place</span>
              </p>
            </div>
          </div>

          {/* Box 3 */}
          <div className="w-full max-w-[484px] min-h-[44px] rounded-lg bg-white/60 border border-white flex items-center px-4 sm:px-6 py-2 gap-4">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
              <path d="M24 12C24 13.024 22.742 13.868 22.49 14.812C22.23 15.788 22.888 17.148 22.394 18.002C21.892 18.87 20.382 18.974 19.678 19.678C18.974 20.382 18.87 21.892 18.002 22.394C17.148 22.888 15.788 22.23 14.812 22.49C13.868 22.742 13.024 24 12 24C10.976 24 10.132 22.742 9.188 22.49C8.212 22.23 6.852 22.888 5.998 22.394C5.13 21.892 5.026 20.382 4.322 19.678C3.618 18.974 2.108 18.87 1.606 18.002C1.112 17.148 1.77 15.788 1.51 14.812C1.258 13.868 0 13.024 0 12C0 10.976 1.258 10.132 1.51 9.188C1.77 8.212 1.112 6.852 1.606 5.998C2.108 5.13 3.618 5.026 4.322 4.322C5.026 3.618 5.13 2.108 5.998 1.606C6.852 1.112 8.212 1.77 9.188 1.51C10.132 1.258 10.976 0 12 0C13.024 0 13.868 1.258 14.812 1.51C15.788 1.77 17.148 1.112 18.002 1.606C18.87 2.108 18.974 3.618 19.678 4.322C20.382 5.026 21.892 5.13 22.394 5.998C22.888 6.852 22.23 8.212 22.49 9.188C22.742 10.132 24 10.976 24 12Z" fill="#EE6C4D"/>
              <path d="M15.4679 8.42393L10.8999 12.9919L8.5319 10.6259C8.28494 10.3791 7.95007 10.2404 7.6009 10.2404C7.25174 10.2404 6.91687 10.3791 6.6699 10.6259C6.42308 10.8729 6.28442 11.2078 6.28442 11.5569C6.28442 11.9061 6.42308 12.241 6.6699 12.4879L9.9919 15.8099C10.2323 16.05 10.5581 16.1849 10.8979 16.1849C11.2377 16.1849 11.5635 16.05 11.8039 15.8099L17.3279 10.2859C17.5747 10.039 17.7134 9.70409 17.7134 9.35493C17.7134 9.00576 17.5747 8.67089 17.3279 8.42393C17.2058 8.30172 17.0608 8.20478 16.9013 8.13864C16.7417 8.0725 16.5706 8.03845 16.3979 8.03845C16.2252 8.03845 16.0541 8.0725 15.8945 8.13864C15.735 8.20478 15.59 8.30172 15.4679 8.42393Z" fill="#FFFCEE"/>
            </svg>
            <div>
              <p className="text-base text-[#343432]" style={{ fontFamily: 'Urbanist, sans-serif', fontWeight: 400 }}>
                Keep your team on <span className="font-semibold text-[#EE6C4D]">the same numbers</span>
              </p>
            </div>
          </div>
        </div>

        {/* Request a Demo Button */}
        <Button
          onClick={() => navigate('/demo')}
          className="mt-8 h-11 px-6"
        >
          Request a Demo
        </Button>
      </div>

      {/* Contact Form Section */}
      <div className="z-10 w-full min-w-0 lg:max-w-[520px]">
        <Card className="w-full bg-white p-6 sm:p-8 border border-[#E8E1D7] rounded-xl shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="firstName" className="block text-sm font-medium text-[#2A2828] mb-2">
                  First Name
                </label>
                <Input
                  id="firstName"
                  name="firstName"
                  type="text"
                  value={formData.firstName}
                  onChange={handleInputChange}
                  placeholder="Enter your first name"
                  className={`w-full placeholder:text-[#6F6863] bg-white dark:bg-white text-[#2A2828] border-[#E8E1D7] ${errors.firstName ? 'border-red-500' : ''}`}
                />
                {errors.firstName && (
                  <p className="text-red-700 text-sm mt-1">{errors.firstName}</p>
                )}
              </div>

              <div>
                <label htmlFor="lastName" className="block text-sm font-medium text-[#2A2828] mb-2">
                  Last Name
                </label>
                <Input
                  id="lastName"
                  name="lastName"
                  type="text"
                  value={formData.lastName}
                  onChange={handleInputChange}
                  placeholder="Enter your last name"
                  className={`w-full placeholder:text-[#6F6863] bg-white dark:bg-white text-[#2A2828] border-[#E8E1D7] ${errors.lastName ? 'border-red-500' : ''}`}
                />
                {errors.lastName && (
                  <p className="text-red-700 text-sm mt-1">{errors.lastName}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-[#2A2828] mb-2">
                  Email
                </label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="Enter your email"
                  className={`w-full placeholder:text-[#6F6863] bg-white dark:bg-white text-[#2A2828] border-[#E8E1D7] ${errors.email ? 'border-red-500' : ''}`}
                />
                {errors.email && (
                  <p className="text-red-700 text-sm mt-1">{errors.email}</p>
                )}
              </div>

              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-[#2A2828] mb-2">
                  Phone Number
                </label>
                <Input
                  id="phone"
                  name="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={handleInputChange}
                  placeholder="Enter your phone number"
                  className={`w-full placeholder:text-[#6F6863] bg-white dark:bg-white text-[#2A2828] border-[#E8E1D7] ${errors.phone ? 'border-red-500' : ''}`}
                />
                {errors.phone && (
                  <p className="text-red-700 text-sm mt-1">{errors.phone}</p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="message" className="block text-sm font-medium text-[#2A2828] mb-2">
                Message
              </label>
              <Textarea
                id="message"
                name="message"
                rows={5}
                value={formData.message}
                onChange={handleInputChange}
                placeholder="Tell us how we can help you..."
                className={`w-full h-[140px] placeholder:text-[#6F6863] bg-white dark:bg-white text-[#2A2828] border-[#E8E1D7] resize-none ${errors.message ? 'border-red-500' : ''}`}
              />
              {errors.message && (
                <p className="text-red-700 text-sm mt-1">{errors.message}</p>
              )}
            </div>

            <InlineError message={submitError} />

            <Button
              type="submit"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <div className="flex items-center justify-center gap-2">
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Sending...
                </div>
              ) : (
                'Send Message'
              )}
            </Button>
          </form>

          {isSubmitted && (
            <div className="mt-4 p-4 bg-green-100 border border-green-300 rounded-lg flex items-start gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
              <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-green-800 font-medium">Message sent successfully!</p>
                <p className="text-green-700 text-sm mt-1">We'll get back to you within 24 hours.</p>
              </div>
              <button
                onClick={handleCloseSuccessModal}
                className="text-green-600 hover:text-green-800 transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  </section>

      {/* FAQ Section */}
      <div id="faq" className="pt-16 sm:pt-20 pb-8">
        <div className="text-center mb-8">
          <h2 className="text-fluid-3xl text-balance bg-[linear-gradient(180deg,#2A2828_0%,#777777_100%)] [-webkit-background-clip:text] bg-clip-text [-webkit-text-fill-color:transparent] [text-fill-color:transparent] mb-4" style={{ fontFamily: 'Urbanist, sans-serif', fontWeight: 600, letterSpacing: '0.02em' }}>
            Frequently Asked Questions
          </h2>
          <p className="text-[#6F6863]">Find answers to common questions about Qwohter</p>
        </div>

        <div className="mx-auto grid max-w-[1120px] grid-cols-1 items-start gap-3 px-5 sm:px-8 lg:grid-cols-2 lg:gap-x-6">
          {/* Two separate columns, so opening one answer doesn't leave a gap in the other. */}
          {[faqs.slice(0, Math.ceil(faqs.length / 2)), faqs.slice(Math.ceil(faqs.length / 2))].map((column, c) => (
          <div key={c} className="grid gap-3">
          {column.map((faq) => {
            const isOpen = openFaqQuestions.has(faq.question);
            return (
              <div key={faq.question} className="rounded-lg border border-[#E8E1D7] bg-white transition-colors hover:border-[#EE6C4D]/50">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleFaq(faq.question)}
                  className="flex w-full items-center justify-between gap-4 rounded-lg px-4 py-3 text-left text-base font-medium text-[#2A2828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {faq.question}
                  <Plus className={`h-4 w-4 flex-shrink-0 text-[#B9472C] transition-transform duration-200 motion-reduce:transition-none ${isOpen ? 'rotate-45' : ''}`} aria-hidden />
                </button>
                {/* Animates to the answer's own height, so a long one is never cut off. */}
                <div className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                  <div className={`overflow-hidden ${isOpen ? '' : 'invisible'}`}>
                    <p className="px-4 pb-4 text-sm leading-6 text-[#4A4542]">{faq.answer}</p>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <Footer />

      {/* CSS Animations */}
      <style>{`
        @keyframes fade-in {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .animate-fade-in {
          animation: fade-in 0.8s ease-out forwards;
        }

        @keyframes fade-in-delay {
          from {
            opacity: 0;
            transform: translateY(-1rem);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .animate-fade-in-delay {
          animation: fade-in-delay 0.8s ease-out forwards;
          animation-delay: var(--animation-delay, 0ms);
        }
      `}</style>
    </div>
  );
};

export default ContactUs;
