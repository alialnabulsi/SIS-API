-- Curated University of Balamand undergraduate catalog subset, sections 4.6 and 4.17.
-- https://balamand.edu.lb/Style%20Library/PDFs/Catalogue/FASUndergrad.pdf
-- FAS, CS, MATH, BS-CS and BS-MATH are SIS bootstrap keys. See README for scope.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '5s';
LOCK TABLE faculty, department, program, course, program_course IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  source record;
  faculty_key integer;
  department_key integer;
  program_key integer;
  cs_program integer;
  math_program integer;
  course_key varchar(20);
BEGIN
  BEGIN
    SELECT faculty_id INTO STRICT faculty_key FROM faculty
    WHERE faculty_code = 'FAS' OR name IN ('Faculty of Arts and Sciences', 'Faculty of Arts & Sciences');
    IF NOT EXISTS (SELECT 1 FROM faculty WHERE faculty_id=faculty_key
      AND name IN ('Faculty of Arts and Sciences', 'Faculty of Arts & Sciences')) THEN
      RAISE EXCEPTION 'Faculty code FAS already identifies a different faculty';
    END IF;
  EXCEPTION WHEN no_data_found THEN
    INSERT INTO faculty(faculty_code,name) VALUES ('FAS','Faculty of Arts and Sciences') RETURNING faculty_id INTO faculty_key;
  END;

  FOR source IN SELECT * FROM (VALUES
    ('CS','Computer Science','BS-CS'), ('MATH','Mathematics','BS-MATH')
  ) AS seed(dept_code, name, program_code) LOOP
    BEGIN
      SELECT department_id INTO STRICT department_key FROM department
      WHERE faculty_id=faculty_key AND (department_code=source.dept_code OR name=source.name);
      IF NOT EXISTS (SELECT 1 FROM department WHERE department_id=department_key AND name=source.name) THEN
        RAISE EXCEPTION 'Department code % already identifies a different department', source.dept_code;
      END IF;
    EXCEPTION WHEN no_data_found THEN
      INSERT INTO department(faculty_id,department_code,name) VALUES (faculty_key,source.dept_code,source.name)
      RETURNING department_id INTO department_key;
    END;

    BEGIN
      SELECT program_id INTO STRICT program_key FROM program WHERE program_code=source.program_code
        OR (department_id=department_key AND degree_level='bachelor'
          AND name IN (source.name,'BS in '||source.name,'Bachelor of Science in '||source.name));
      IF NOT EXISTS (SELECT 1 FROM program WHERE program_id=program_key AND department_id=department_key
        AND degree_level='bachelor' AND name IN (source.name,'BS in '||source.name,'Bachelor of Science in '||source.name)) THEN
        RAISE EXCEPTION 'Program code % already identifies a different degree', source.program_code;
      END IF;
    EXCEPTION WHEN no_data_found THEN
      INSERT INTO program(program_code,department_id,name,degree_level)
      VALUES (source.program_code,department_key,'BS in '||source.name,'bachelor') RETURNING program_id INTO program_key;
    END;
    IF source.dept_code='CS' THEN cs_program := program_key; ELSE math_program := program_key; END IF;
  END LOOP;

  FOR source IN SELECT * FROM (VALUES
    ('CSIS 200','Introduction to Computers & Programming',3,true,false),
    ('CSIS 215','Object Oriented Programming',3,true,false),
    ('CSIS 216','Data Structures',3,true,false),
    ('CSIS 270','Databases',3,true,false),
    ('MATH 200','Calculus I',3,false,true),
    ('MATH 202','Calculus II',3,false,true),
    ('MATH 246','Probability',3,true,true)
  ) AS seed(code,name,credits,cs,math) LOOP
    BEGIN
      SELECT course_code INTO STRICT course_key FROM course
      WHERE regexp_replace(upper(course_code),'[[:space:]]','','g')=replace(source.code,' ','');
    EXCEPTION WHEN no_data_found THEN
      INSERT INTO course(course_code,name,credits) VALUES (source.code,source.name,source.credits)
      RETURNING course_code INTO course_key;
    END;
    INSERT INTO program_course(program_id,course_code,requirement_type)
    SELECT p.id,course_key,'required' FROM (VALUES (cs_program,source.cs),(math_program,source.math)) AS p(id,should_link)
    WHERE p.should_link ON CONFLICT (program_id,course_code) DO NOTHING;
  END LOOP;
END $$;
COMMIT;
