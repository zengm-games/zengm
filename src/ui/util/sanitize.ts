import DOMPurify from "dompurify";

DOMPurify.setConfig({
	ADD_ATTR: ["target"],

	// Some of this HTML comes from league files, which people download from strangers. DOMPurify blocks scripts, but by default it allows forms, which could be used to show a fake login page that sends passwords somewhere else. Other markup and styling is intentionally still allowed, because people use it to customize events and messages in league files.
	FORBID_TAGS: ["button", "form", "input", "select", "style", "textarea"],
});

export const sanitize = (dirty: string) => {
	// https://developer.mozilla.org/en-US/docs/Web/API/HTML_Sanitizer_API - Chrome 146, Firefox 150, Safari ?
	return DOMPurify.sanitize(dirty);
};
