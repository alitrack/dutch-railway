SET threads=4;
CREATE TEMP TABLE stops AS SELECT "Service:Date"::date AS d, "Stop:Station code" AS code, "Stop:Station name" AS station, "Service:RDT-ID"::INTEGER AS train FROM 'services-2023.parquet' UNION ALL SELECT "Service:Date"::date, "Stop:Station code", "Stop:Station name", "Service:RDT-ID"::INTEGER FROM 'services-2024.csv.gz';
SELECT year(d),count(*),count(distinct train),count(distinct d) FROM stops GROUP BY ALL;
COPY (select d,code,station,count(*)::int n from stops group by all order by d,code) TO 'daily.parquet' (compression zstd);
COPY (select year(d) y,month(d) m,isodow(d) w,count(distinct train)::int n from stops group by all order by all) TO 'rides.parquet';
COPY (select *, strftime(d,'%Y-%m') as period from stops order by d,train) TO 'detail' (FORMAT parquet, PARTITION_BY(period), compression zstd, OVERWRITE_OR_IGNORE);
COPY (select code,name_long as station, geo_lat as lat,geo_lng as lon,country from 'stations-2023-09.csv') TO 'stations.parquet';
SELECT month(d),station,count(*) n FROM stops WHERE year(d)=2023 GROUP BY 1,2 QUALIFY row_number() over(partition by month(d) order by n desc)=1 order by 1;
