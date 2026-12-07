import StarterKit from '@tiptap/starter-kit';

/** What an article's text can contain. */
export const articleKit = (openOnClick: boolean) =>
  StarterKit.configure({ heading: { levels: [2, 3] }, link: { openOnClick, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } } });
