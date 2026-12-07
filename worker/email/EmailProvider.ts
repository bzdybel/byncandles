/** Email port: Resend or noop (MOCK_EMAIL=1 - content only in the logs). */

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** HTML version - clients that show HTML use it, the rest the text. */
  html?: string;
  replyTo?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<{ messageId: string }>;
}
