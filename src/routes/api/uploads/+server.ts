export const prerender = false;


import { UploadService } from '../../../lib/server/services/upload.service';
import { HttpException } from '../../../lib/server/exceptions/http.exception';
import { isOwner } from '#lib/server/utils/project-visibility.js';

const uploadService = new UploadService();

export async function POST({ request, locals }) {
  if (!isOwner(locals)) {
    return Response.json({ message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await uploadService.uploadFile(request);
    return Response.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof HttpException) {
      return Response.json({ message: e.message }, { status: e.status });
    }
    return Response.json({ message: 'Internal Server Error' }, { status: 500 });
  }
}
