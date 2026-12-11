import { describe, expect, it } from 'vitest';
import { useAction, useMutation, useQuery } from '../scripts/mirror/convex';

describe('read-only mirror providers for current upstream',()=>{
  it('supplies the current movie-round query shape without real user data',()=>{
    expect(useQuery('movieMonday:getRound' as never)).toEqual({nominations:[],ballotCount:0,myRanking:[],closed:null});
  });
  it('exports new action hooks while rejecting every write',async()=>{
    await expect(useAction('movieMonday:nominate' as never)()).rejects.toThrow('Read-only local mirror');
    await expect(useMutation('movieMonday:castBallot' as never)()).rejects.toThrow('Read-only local mirror');
  });
});
