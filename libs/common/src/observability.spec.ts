import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { RequestErrorFilter } from './observability';

function setup() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const res = { status, setHeader: jest.fn(), header: jest.fn() };
  const req = { header: () => 'req-1', headers: { 'x-request-id': 'req-1' } };
  const host = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost;
  const logger = { error: jest.fn() };
  const filter = new RequestErrorFilter(logger as never);
  return { filter, host, logger, json, status };
}

describe('RequestErrorFilter', () => {
  it('logs message and stack of the original error on 5xx without leaking them', () => {
    const { filter, host, logger, json, status } = setup();
    const error = new Error(
      'operator does not exist: character varying = uuid',
    );
    filter.catch(error, host);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Request failed',
        statusCode: 500,
        requestId: 'req-1',
        errorMessage: 'operator does not exist: character varying = uuid',
        stack: error.stack,
      }),
    );
    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      statusCode: 500,
      error: 'Service Error',
      message: 'Internal server error',
      requestId: 'req-1',
    });
    expect(JSON.stringify(body)).not.toContain('character varying');
  });

  it('handles non-Error throwables on 5xx', () => {
    const { filter, host, logger } = setup();
    filter.catch('boom', host);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ errorMessage: 'boom', stack: undefined }),
    );
  });

  it('does not log 4xx and keeps their response', () => {
    const { filter, host, logger, json, status } = setup();
    filter.catch(new BadRequestException('bad input'), host);
    expect(logger.error).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json.mock.calls[0][0]).toMatchObject({
      statusCode: 400,
      message: 'bad input',
    });
  });
});
