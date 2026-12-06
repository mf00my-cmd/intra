declare global {
  namespace App {
    interface Locals {
      sessionDeadline: number | null;
    }
  }
}

export {};
