#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <omp.h>

/* Each row is one student's answers; workers write disjoint result slots. */
static void grade(size_t n, int q, const int *key, const int *points,
                  const int8_t *answers, int *out, int threads) {
    #pragma omp parallel for schedule(static) num_threads(threads) if(threads > 1)
    for (size_t i = 0; i < n; ++i) {
        int sum = 0;
        for (int j = 0; j < q; ++j)
            if (answers[i*(size_t)q+j] == key[j]) sum += points[j];
        out[i] = sum;
    }
}
int main(int argc, char **argv) {
    int bench = argc > 1 && strcmp(argv[1], "--bench") == 0;
    int threads = omp_get_max_threads();
    if (threads > 8) threads = 8;
    if (bench && argc > 2) threads = atoi(argv[2]);
    if (threads < 1 || threads > 8) return 2;
    omp_set_dynamic(0);
    size_t n = 0; int q = 0;
    if (bench) { n = argc > 3 ? strtoull(argv[3], NULL, 10) : 200000; q = 100; }
    else if (scanf("%zu%d", &n, &q) != 2) return 2;
    if (n == 0 || n > 1000000 || q < 1 || q > 100) return 2;
    int key[100], points[100];
    int8_t *a = malloc(n*(size_t)q); int *out = malloc(n*sizeof *out);
    int *ref = bench ? malloc(n*sizeof *ref) : NULL;
    int rc = 2;
    if (!a || !out || (bench && !ref)) goto done;
    for (int j=0;j<q;j++) {
        if (bench) { key[j]=j%4; points[j]=1+j%5; }
        else if (scanf("%d%d", &key[j], &points[j]) != 2 || key[j]<-2 || key[j]>7 || points[j]<0 || points[j]>100) goto done;
    }
    for (size_t i=0;i<n*(size_t)q;i++) {
        int x;
        if (bench) x=(int)((i*17u+i/101u)%5u)-1;
        else if (scanf("%d", &x)!=1 || x < -1 || x > 7) goto done;
        a[i]=(int8_t)x;
    }
    if (bench) {
        /* Warm both modes, then alternate order; report best of five pairs. */
        grade(n,q,key,points,a,ref,1); grade(n,q,key,points,a,out,threads);
        double ts=1e9,tp=1e9;
        for (int r=0;r<5;r++) {
            double t=omp_get_wtime();
            if (r%2==0) { grade(n,q,key,points,a,ref,1); double d=omp_get_wtime()-t; if(d<ts)ts=d; t=omp_get_wtime(); grade(n,q,key,points,a,out,threads); d=omp_get_wtime()-t; if(d<tp)tp=d; }
            else { grade(n,q,key,points,a,out,threads); double d=omp_get_wtime()-t; if(d<tp)tp=d; t=omp_get_wtime(); grade(n,q,key,points,a,ref,1); d=omp_get_wtime()-t; if(d<ts)ts=d; }
            if (memcmp(ref,out,n*sizeof *out)!=0) goto done;
        }
        printf("rows=%zu questions=%d threads=%d sequential_ms=%.3f parallel_ms=%.3f speedup=%.3f equal=yes\n",n,q,threads,ts*1000,tp*1000,ts/tp);
    } else {
        grade(n,q,key,points,a,out,threads);
        for(size_t i=0;i<n;i++) printf("%d\n",out[i]);
    }
    rc=0;
 done: free(a); free(out); free(ref); return rc;
}
