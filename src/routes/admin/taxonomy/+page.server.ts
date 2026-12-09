import { fail, redirect } from '@sveltejs/kit';
import type { TagKind } from '$lib/taxonomy';
import { resolveAdminSession } from '$lib/server/auth';
import { SESSION_COOKIE_NAME } from '$lib/server/auth-policy';
import { TaxonomyError, createTag, deleteTag, listTags, updateTag } from '$lib/server/taxonomy';
import type { Actions, PageServerLoad } from './$types';

const tagKinds: TagKind[] = ['body_focus', 'discipline', 'experience_level', 'equipment'];

function isTagKind(value: string): value is TagKind {
  return (tagKinds as string[]).includes(value);
}

function taxonomyFailure(error: unknown, nameField: string, parentField: string) {
  if (error instanceof TaxonomyError) {
    if (error.code === 'duplicate') {
      return fail(400, {
        message: 'A tag with that name already exists.',
        fieldId: nameField,
      });
    }
    if (error.code === 'name') {
      return fail(400, {
        message: 'Enter a name with at least one Latin letter or digit.',
        fieldId: nameField,
      });
    }
    if (error.code === 'slug') {
      return fail(400, {
        message: 'A tag with that slug already exists. Choose a different name.',
        fieldId: nameField,
      });
    }
    if (error.code === 'cycle') {
      return fail(400, {
        message: 'That parent would create a cycle.',
        fieldId: parentField,
      });
    }
    if (error.code === 'in_use') {
      return fail(409, {
        message: 'Reassign child tags and routine assignments before deleting.',
        fieldId: null,
      });
    }
    return fail(400, {
      message: 'Choose a valid parent tag.',
      fieldId: parentField,
    });
  }
  return fail(400, {
    message: 'The tag could not be saved.',
    fieldId: nameField,
  });
}

export const load: PageServerLoad = async ({ locals }) => ({
  tags: await listTags(locals.databaseUrl, locals.databaseSsl),
});

export const actions: Actions = {
  create: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const kindValue = form.get('kind');
    const kind = typeof kindValue === 'string' ? kindValue : '';
    if (!isTagKind(kind)) {
      return fail(400, { message: 'Choose a tag kind.', fieldId: 'add-kind' });
    }
    const nameValue = form.get('name');
    const name = typeof nameValue === 'string' ? nameValue : '';
    if (!name.trim()) {
      return fail(400, { message: 'Enter a tag name.', fieldId: 'add-name' });
    }
    const parentValue = form.get('parentId');
    const parentId = typeof parentValue === 'string' && parentValue ? parentValue : null;
    if (parentId && kind !== 'body_focus') {
      return fail(400, {
        message: 'Only body focus tags can have a parent.',
        fieldId: 'add-parent',
      });
    }

    try {
      await createTag(
        locals.databaseUrl,
        { kind, name, parentId, actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      return taxonomyFailure(error, 'add-name', 'add-parent');
    }
    redirect(303, '/admin/taxonomy');
  },

  update: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const tagIdValue = form.get('tagId');
    const tagId = typeof tagIdValue === 'string' ? tagIdValue : '';
    const nameValue = form.get('name');
    const name = typeof nameValue === 'string' ? nameValue : '';
    const nameField = `edit-name-${tagId}`;
    const parentField = `edit-parent-${tagId}`;
    if (!name.trim()) {
      return fail(400, { message: 'Enter a tag name.', fieldId: nameField });
    }
    const parentValue = form.get('parentId');
    const parentId =
      parentValue === null
        ? undefined
        : typeof parentValue === 'string' && parentValue
          ? parentValue
          : null;

    try {
      await updateTag(
        locals.databaseUrl,
        tagId,
        { name, parentId, actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      return taxonomyFailure(error, nameField, parentField);
    }
    redirect(303, '/admin/taxonomy');
  },

  delete: async ({ request, cookies, locals }) => {
    const token = cookies.get(SESSION_COOKIE_NAME) ?? '';
    const session = await resolveAdminSession(locals.databaseUrl, token, locals.databaseSsl);
    if (session.status !== 'authenticated') {
      redirect(303, '/admin/login');
    }

    const form = await request.formData();
    const tagIdValue = form.get('tagId');
    const tagId = typeof tagIdValue === 'string' ? tagIdValue : '';
    try {
      await deleteTag(
        locals.databaseUrl,
        tagId,
        { actorUserId: session.userId },
        locals.databaseSsl,
      );
    } catch (error) {
      if (error instanceof TaxonomyError && error.code === 'in_use') {
        return fail(409, {
          message: 'Reassign child tags and routine assignments before deleting.',
          fieldId: null,
        });
      }
      if (error instanceof TaxonomyError) {
        return fail(400, {
          message: 'The tag could not be deleted.',
          fieldId: null,
        });
      }
      return fail(400, {
        message: 'The tag could not be deleted.',
        fieldId: null,
      });
    }
    redirect(303, '/admin/taxonomy');
  },
};
