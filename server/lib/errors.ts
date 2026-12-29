/*
  An error the person may read: the API answers with its status and message. Anything else becomes a plain 500.
*/
export class Failure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
