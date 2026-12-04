export interface CreateAdminAccountInput {
  email: string;
  password: string;
}

export interface AdminAccount {
  id: string;
  email: string;
}

export async function createAdminAccount(
  databaseUrl: string,
  input: CreateAdminAccountInput,
): Promise<AdminAccount> {
  throw new Error('not implemented');
}

export async function setAdminPassword(
  databaseUrl: string,
  email: string,
  password: string,
): Promise<void> {
  throw new Error('not implemented');
}

export async function setAdminDisabled(
  databaseUrl: string,
  email: string,
  disabled: boolean,
): Promise<void> {
  throw new Error('not implemented');
}
