import { Body, type ArgumentMetadata, Injectable, type PipeTransform } from '@nestjs/common';
import { ERROR_CODES } from '@mfaa/contracts';
import { AppError } from '@mfaa/core';
import type { ZodTypeAny } from 'zod';

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodTypeAny) {}

  transform(value: unknown, _metadata: ArgumentMetadata): unknown {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new AppError(
        ERROR_CODES.VALIDATION_ERROR,
        400,
        '请求参数不合法',
        result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }
    return result.data;
  }
}

export const ZodBody = (schema: ZodTypeAny): ParameterDecorator => Body(new ZodValidationPipe(schema));
